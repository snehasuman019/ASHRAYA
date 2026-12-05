import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import NoReturn

from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import set_committed_value

from app.config import (
    REFRESH_TOKEN_LIFETIME_DAYS,
    SESSION_ABSOLUTE_LIFETIME_DAYS,
)
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.models.user_session import UserSession


class SessionAuthenticationError(Exception):
    """Generic failure for refresh credentials that cannot authenticate."""

    def __init__(self) -> None:
        super().__init__("Invalid or expired refresh token.")


def _hash_refresh_token(raw_token: str) -> bytes:
    return hashlib.sha256(raw_token.encode("ascii")).digest()


def _new_raw_refresh_token() -> str:
    return secrets.token_urlsafe(32)


def _reject(db: Session) -> NoReturn:
    db.rollback()
    raise SessionAuthenticationError()


def _commit_preserving_session_id(
    db: Session,
    user_session: UserSession,
) -> UserSession:
    # SQLAlchemy expires ORM instances on commit. Preserve the id so the caller
    # can immediately issue a sid claim without an extra database read.
    session_id = user_session.id
    db.commit()
    set_committed_value(user_session, "id", session_id)
    return user_session


def create_user_session(
    db: Session,
    user_id: uuid.UUID,
) -> tuple[UserSession, str]:
    """Create a committed session and return its raw initial refresh token."""
    user = db.scalar(select(User).where(User.id == user_id))
    if user is None or not user.is_active:
        _reject(db)

    now = datetime.now(timezone.utc)
    session_expires_at = now + timedelta(days=SESSION_ABSOLUTE_LIFETIME_DAYS)
    token_expires_at = min(
        now + timedelta(days=REFRESH_TOKEN_LIFETIME_DAYS),
        session_expires_at,
    )
    user_session = UserSession(
        id=uuid.uuid4(),
        user_id=user_id,
        created_at=now,
        last_activity_at=now,
        expires_at=session_expires_at,
    )
    raw_token = _new_raw_refresh_token()
    refresh_token = RefreshToken(
        id=uuid.uuid4(),
        session_id=user_session.id,
        session_expires_at=session_expires_at,
        token_hash=_hash_refresh_token(raw_token),
        generation=1,
        created_at=now,
        expires_at=token_expires_at,
    )

    db.add(user_session)
    db.flush()
    db.add(refresh_token)
    db.flush()
    committed_session = _commit_preserving_session_id(db, user_session)
    return committed_session, raw_token


def _revoke_and_reject(
    db: Session,
    user_session: UserSession,
    now: datetime,
    reason: str,
) -> NoReturn:
    user_session.revoked_at = now
    user_session.revocation_reason = reason
    db.add(user_session)
    # Reuse/inactive-user revocation must persist before the generic failure
    # leaves the service. Do not catch commit/database errors here.
    db.commit()
    raise SessionAuthenticationError()


def rotate_refresh_token(
    db: Session,
    raw_token: str,
) -> tuple[UserSession, str]:
    """Consume a refresh token and commit its successor before returning it."""
    if not isinstance(raw_token, str) or not raw_token or len(raw_token) > 128:
        _reject(db)
    try:
        token_hash = _hash_refresh_token(raw_token)
    except UnicodeEncodeError:
        _reject(db)

    # Lock order is always refresh token first, parent session second. Do not
    # filter consumed/expired token rows: consumed hashes are replay evidence.
    refresh_token = db.scalar(
        select(RefreshToken)
        .where(RefreshToken.token_hash == token_hash)
        .with_for_update()
    )
    if refresh_token is None:
        _reject(db)

    user_session = db.scalar(
        select(UserSession)
        .where(UserSession.id == refresh_token.session_id)
        .with_for_update()
    )
    if user_session is None:
        _reject(db)

    now = datetime.now(timezone.utc)
    if user_session.revoked_at is not None or user_session.expires_at <= now:
        _reject(db)

    # Check consumed status before the individual token expiry so replay of an
    # old generation remains detectable while its parent session is active.
    if refresh_token.consumed_at is not None:
        _revoke_and_reject(db, user_session, now, "refresh_reuse")

    user = db.scalar(select(User).where(User.id == user_session.user_id))
    if user is None or not user.is_active:
        _revoke_and_reject(db, user_session, now, "inactive_user")

    if refresh_token.expires_at <= now:
        _reject(db)

    next_expiry = min(
        now + timedelta(days=REFRESH_TOKEN_LIFETIME_DAYS),
        user_session.expires_at,
    )
    if next_expiry <= now:
        _reject(db)

    next_raw_token = _new_raw_refresh_token()
    next_token = RefreshToken(
        id=uuid.uuid4(),
        session_id=user_session.id,
        session_expires_at=user_session.expires_at,
        token_hash=_hash_refresh_token(next_raw_token),
        generation=refresh_token.generation + 1,
        created_at=now,
        expires_at=next_expiry,
    )

    # Release the partial unique index slot before inserting its successor.
    refresh_token.consumed_at = now
    db.add(refresh_token)
    db.flush()

    db.add(next_token)
    db.flush()
    refresh_token.replaced_by_id = next_token.id
    user_session.last_activity_at = now
    db.add_all([refresh_token, user_session])

    committed_session = _commit_preserving_session_id(db, user_session)
    return committed_session, next_raw_token


def revoke_user_session(
    db: Session,
    user_id: uuid.UUID,
    session_id: uuid.UUID,
) -> None:
    """Revoke one owned session without acquiring refresh-token locks."""
    user_session = db.scalar(
        select(UserSession)
        .where(
            UserSession.id == session_id,
            UserSession.user_id == user_id,
        )
        .with_for_update()
    )
    if user_session is None:
        db.rollback()
        return

    if user_session.revoked_at is None:
        user_session.revoked_at = datetime.now(timezone.utc)
        user_session.revocation_reason = "logout"
        db.add(user_session)
    db.commit()


def revoke_all_user_sessions(db: Session, user_id: uuid.UUID) -> None:
    """Revoke every active session in stable ID order, without token locks."""
    now = datetime.now(timezone.utc)
    user_sessions = list(
        db.scalars(
            select(UserSession)
            .where(
                UserSession.user_id == user_id,
                UserSession.revoked_at.is_(None),
                UserSession.expires_at > now,
            )
            .order_by(UserSession.id)
            .with_for_update()
        ).all()
    )
    for user_session in user_sessions:
        user_session.revoked_at = now
        user_session.revocation_reason = "logout_all"
    if user_sessions:
        db.add_all(user_sessions)
    db.commit()
