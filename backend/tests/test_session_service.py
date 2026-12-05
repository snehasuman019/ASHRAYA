from __future__ import annotations

import hashlib
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

def _create_user(db: Session, *, active: bool = True) -> uuid.UUID:
    from app.models.user import User

    user = User(
        email=f"session-{uuid.uuid4()}@example.invalid",
        hashed_password="test-only-password-hash",
        is_active=active,
    )
    db.add(user)
    db.flush()
    user_id = user.id
    db.commit()
    return user_id


def _token_hash(raw_token: str) -> bytes:
    return hashlib.sha256(raw_token.encode("ascii")).digest()


def _create_session(db: Session) -> tuple[UserSession, str]:
    from app.services.session_service import create_user_session

    user_id = _create_user(db)
    return create_user_session(db, user_id)


def _count_session_tokens(db: Session, session_id: uuid.UUID) -> int:
    from app.models.refresh_token import RefreshToken

    return db.scalar(
        select(func.count())
        .select_from(RefreshToken)
        .where(RefreshToken.session_id == session_id)
    )


def test_session_creation_persists_only_initial_token_hash(test_engine):
    from app.config import SESSION_ABSOLUTE_LIFETIME_DAYS
    from app.models.refresh_token import RefreshToken
    from app.models.user_session import UserSession

    with Session(test_engine) as db:
        before = datetime.now(timezone.utc)
        user_session, raw_token = _create_session(db)
        session_id = user_session.id
        after = datetime.now(timezone.utc)

        stored_session = db.get(UserSession, session_id)
        stored_token = db.scalar(
            select(RefreshToken).where(RefreshToken.session_id == session_id)
        )

        assert stored_session is not None
        assert stored_token is not None
        assert stored_session.created_at >= before
        assert stored_session.created_at <= after
        assert stored_session.expires_at - stored_session.created_at == timedelta(
            days=SESSION_ABSOLUTE_LIFETIME_DAYS
        )
        assert stored_token.generation == 1
        assert stored_token.token_hash == _token_hash(raw_token)
        assert len(stored_token.token_hash) == 32
        assert stored_token.expires_at <= stored_session.expires_at
        assert stored_token.consumed_at is None
        assert stored_token.replaced_by_id is None


def test_creation_rejects_inactive_user_without_creating_session(test_engine):
    from app.models.user_session import UserSession
    from app.services.session_service import (
        SessionAuthenticationError,
        create_user_session,
    )

    with Session(test_engine) as db:
        user_id = _create_user(db, active=False)

        with pytest.raises(SessionAuthenticationError):
            create_user_session(db, user_id)

        assert db.scalar(
            select(func.count())
            .select_from(UserSession)
            .where(UserSession.user_id == user_id)
        ) == 0


def test_rotation_increments_generation_links_successor_and_preserves_expiry(
    test_engine,
):
    from app.models.refresh_token import RefreshToken
    from app.models.user_session import UserSession
    from app.services.session_service import rotate_refresh_token

    with Session(test_engine) as db:
        user_session, first_raw = _create_session(db)
        session_id = user_session.id
        absolute_expiry = user_session.expires_at
        first_hash = _token_hash(first_raw)

        rotated_session, next_raw = rotate_refresh_token(db, first_raw)

        first = db.scalar(
            select(RefreshToken).where(RefreshToken.token_hash == first_hash)
        )
        successor = db.scalar(
            select(RefreshToken).where(
                RefreshToken.token_hash == _token_hash(next_raw)
            )
        )
        stored_session = db.get(UserSession, session_id)

        assert rotated_session.id == session_id
        assert first is not None
        assert successor is not None
        assert stored_session is not None
        assert first.consumed_at is not None
        assert first.replaced_by_id == successor.id
        assert successor.generation == first.generation + 1
        assert successor.session_id == session_id
        assert successor.session_expires_at == absolute_expiry
        assert successor.expires_at <= absolute_expiry
        assert stored_session.expires_at == absolute_expiry
        assert stored_session.last_activity_at >= first.consumed_at
        assert _count_session_tokens(db, session_id) == 2


def test_unknown_and_malformed_tokens_are_rejected_without_rotation(test_engine):
    from app.services.session_service import (
        SessionAuthenticationError,
        rotate_refresh_token,
    )

    with Session(test_engine) as db:
        user_session, _raw_token = _create_session(db)
        session_id = user_session.id

        for invalid_token in ("not-a-refresh-token", "☃"):
            with pytest.raises(SessionAuthenticationError):
                rotate_refresh_token(db, invalid_token)

        assert _count_session_tokens(db, session_id) == 1


def test_expired_unconsumed_refresh_token_is_rejected(test_engine):
    from app.models.refresh_token import RefreshToken
    from app.services.session_service import (
        SessionAuthenticationError,
        rotate_refresh_token,
    )

    with Session(test_engine) as db:
        user_session, raw_token = _create_session(db)
        session_id = user_session.id
        token = db.scalar(
            select(RefreshToken).where(
                RefreshToken.token_hash == _token_hash(raw_token)
            )
        )
        now = datetime.now(timezone.utc)
        token.created_at = now - timedelta(days=2)
        token.expires_at = now - timedelta(seconds=1)
        db.commit()

        with pytest.raises(SessionAuthenticationError):
            rotate_refresh_token(db, raw_token)

        unchanged = db.scalar(
            select(RefreshToken).where(RefreshToken.id == token.id)
        )
        assert unchanged.consumed_at is None
        assert _count_session_tokens(db, session_id) == 1


def test_expired_session_is_rejected(test_engine):
    from app.models.refresh_token import RefreshToken
    from app.models.user_session import UserSession
    from app.services.session_service import (
        SessionAuthenticationError,
        rotate_refresh_token,
    )

    with Session(test_engine) as db:
        user_id = _create_user(db)
        now = datetime.now(timezone.utc)
        created_at = now - timedelta(days=2)
        session_expiry = now - timedelta(days=1)
        user_session = UserSession(
            id=uuid.uuid4(),
            user_id=user_id,
            created_at=created_at,
            last_activity_at=created_at,
            expires_at=session_expiry,
        )
        raw_token = "expired-session-probe"
        refresh_token = RefreshToken(
            session_id=user_session.id,
            session_expires_at=session_expiry,
            token_hash=_token_hash(raw_token),
            generation=1,
            created_at=created_at,
            expires_at=session_expiry,
        )
        db.add(user_session)
        db.flush()
        db.add(refresh_token)
        db.commit()

        with pytest.raises(SessionAuthenticationError):
            rotate_refresh_token(db, raw_token)

        persisted_session = db.get(UserSession, user_session.id)
        assert persisted_session.revoked_at is None


def test_revoked_session_is_rejected_without_being_revived(test_engine):
    from app.models.user_session import UserSession
    from app.services.session_service import (
        SessionAuthenticationError,
        rotate_refresh_token,
    )

    with Session(test_engine) as db:
        user_session, raw_token = _create_session(db)
        session_id = user_session.id
        user_session.revoked_at = datetime.now(timezone.utc)
        user_session.revocation_reason = "logout"
        db.commit()

        with pytest.raises(SessionAuthenticationError):
            rotate_refresh_token(db, raw_token)

        persisted_session = db.get(UserSession, session_id)
        assert persisted_session.revocation_reason == "logout"
        assert persisted_session.revoked_at is not None
        assert _count_session_tokens(db, session_id) == 1


def test_refresh_for_inactive_user_revokes_session(test_engine):
    from app.models.user import User
    from app.models.user_session import UserSession
    from app.services.session_service import (
        SessionAuthenticationError,
        rotate_refresh_token,
    )

    with Session(test_engine) as db:
        user_session, raw_token = _create_session(db)
        session_id = user_session.id
        user = db.get(User, user_session.user_id)
        user.is_active = False
        db.commit()

        with pytest.raises(SessionAuthenticationError):
            rotate_refresh_token(db, raw_token)

        persisted_session = db.get(UserSession, session_id)
        assert persisted_session.revoked_at is not None
        assert persisted_session.revocation_reason == "inactive_user"
        assert _count_session_tokens(db, session_id) == 1


def test_consumed_token_replay_revokes_entire_session_family(test_engine):
    from app.models.user_session import UserSession
    from app.services.session_service import (
        SessionAuthenticationError,
        rotate_refresh_token,
    )

    with Session(test_engine) as db:
        user_session, first_raw = _create_session(db)
        session_id = user_session.id
        _rotated_session, _next_raw = rotate_refresh_token(db, first_raw)

        with pytest.raises(SessionAuthenticationError):
            rotate_refresh_token(db, first_raw)

        persisted_session = db.get(UserSession, session_id)
        assert persisted_session.revoked_at is not None
        assert persisted_session.revocation_reason == "refresh_reuse"
        assert _count_session_tokens(db, session_id) == 2


def test_consumed_token_replay_is_detected_after_token_expiration(test_engine):
    from app.models.refresh_token import RefreshToken
    from app.models.user_session import UserSession
    from app.services.session_service import (
        SessionAuthenticationError,
        rotate_refresh_token,
    )

    with Session(test_engine) as db:
        user_session, old_raw = _create_session(db)
        session_id = user_session.id
        now = datetime.now(timezone.utc)
        old = db.scalar(
            select(RefreshToken).where(
                RefreshToken.token_hash == _token_hash(old_raw)
            )
        )
        old.created_at = now - timedelta(days=2)
        old.expires_at = now - timedelta(days=1)
        old.consumed_at = now - timedelta(days=1)
        successor = RefreshToken(
            session_id=session_id,
            session_expires_at=user_session.expires_at,
            token_hash=_token_hash("successor-probe"),
            generation=2,
            created_at=now - timedelta(days=1),
            expires_at=user_session.expires_at,
        )
        db.add(old)
        db.flush()
        db.add(successor)
        db.flush()
        old.replaced_by_id = successor.id
        db.commit()

        with pytest.raises(SessionAuthenticationError):
            rotate_refresh_token(db, old_raw)

        persisted_session = db.get(UserSession, session_id)
        assert persisted_session.revoked_at is not None
        assert persisted_session.revocation_reason == "refresh_reuse"
        assert _count_session_tokens(db, session_id) == 2


def test_concurrent_refresh_serializes_and_detects_competing_replay(test_engine):
    from app.models.user_session import UserSession
    from app.services.session_service import (
        SessionAuthenticationError,
        create_user_session,
        rotate_refresh_token,
    )

    with Session(test_engine) as setup_db:
        user_session, raw_token = _create_session(setup_db)
        session_id = user_session.id

    barrier = Barrier(2)

    def attempt_refresh() -> str:
        with Session(test_engine) as worker_db:
            barrier.wait(timeout=10)
            try:
                rotated_session, replacement = rotate_refresh_token(
                    worker_db,
                    raw_token,
                )
                # Consume values locally without returning or displaying the
                # refresh credential from the worker thread.
                assert rotated_session.id == session_id
                return "rotated" if bool(replacement) else "failed"
            except SessionAuthenticationError:
                return "rejected"

    with ThreadPoolExecutor(max_workers=2) as executor:
        futures = [executor.submit(attempt_refresh) for _ in range(2)]
        outcomes = [future.result(timeout=30) for future in futures]

    assert sorted(outcomes) == ["rejected", "rotated"]
    with Session(test_engine) as verify_db:
        persisted_session = verify_db.get(UserSession, session_id)
        assert persisted_session.revoked_at is not None
        assert persisted_session.revocation_reason == "refresh_reuse"
        assert _count_session_tokens(verify_db, session_id) == 2


def test_session_and_refresh_tables_exist_after_test_migration(test_engine):
    from sqlalchemy import inspect

    tables = set(inspect(test_engine).get_table_names())
    assert "user_sessions" in tables
    assert "refresh_tokens" in tables
