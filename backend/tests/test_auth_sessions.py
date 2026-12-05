import hashlib
from datetime import datetime, timedelta, timezone
import uuid

import jwt
import pytest
from sqlalchemy.orm import Session


def _login_with_refresh_cookie(client, email):
    from app.config import REFRESH_COOKIE_NAME

    registered = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "Correct-Horse-42!"},
    )
    assert registered.status_code == 201
    response = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "Correct-Horse-42!"},
    )
    assert response.status_code == 200
    return (
        response,
        client.cookies.get(REFRESH_COOKIE_NAME),
        response.headers.get("X-CSRF-Token"),
    )


def _create_user_and_session(db_connection, *, active=True):
    from app.core.security import create_access_token, hash_password
    from app.models.user import User
    from app.services.session_service import create_user_session

    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        user = User(
            email=f"sid-{uuid.uuid4()}@example.com",
            hashed_password=hash_password("test-password-only"),
            is_active=True,
        )
        db.add(user)
        db.flush()
        user_id = user.id
        db.commit()

        if not active:
            # Create the session while active, then deactivate the account so
            # the dependency must reject the otherwise valid session token.
            user_session, _refresh_token = create_user_session(db, user_id)
            user.is_active = False
            db.commit()
        else:
            user_session, _refresh_token = create_user_session(db, user_id)

        access_token = create_access_token(
            subject=str(user_id),
            sid=user_session.id,
        )
        return user_id, user_session.id, access_token


def test_access_token_issuance_includes_uuid_sid(test_engine):
    from app.core.security import create_access_token, decode_access_token

    session_id = uuid.uuid4()
    token = create_access_token(subject=str(uuid.uuid4()), sid=session_id)

    assert decode_access_token(token)["sid"] == str(session_id)


def test_login_creates_session_and_sets_only_http_only_refresh_cookie(
    api_client,
    db_connection,
):
    from app.config import REFRESH_COOKIE_NAME
    from app.core.security import decode_access_token
    from app.models.refresh_token import RefreshToken
    from app.models.user import User
    from app.models.user_session import UserSession
    from sqlalchemy import select

    registered = api_client.post(
        "/api/v1/auth/register",
        json={
            "email": "stage3-login@example.com",
            "password": "Correct-Horse-42!",
        },
    )
    assert registered.status_code == 201

    response = api_client.post(
        "/api/v1/auth/login",
        json={
            "email": "stage3-login@example.com",
            "password": "Correct-Horse-42!",
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"access_token", "token_type", "expires_in"}
    assert body["token_type"] == "bearer"
    assert body["expires_in"] > 0
    raw_refresh_token = api_client.cookies.get(REFRESH_COOKIE_NAME)
    assert raw_refresh_token
    assert raw_refresh_token not in response.text

    token_payload = decode_access_token(body["access_token"])
    assert token_payload is not None
    session_id = uuid.UUID(token_payload["sid"])
    cookie_header = response.headers["set-cookie"].lower()
    assert f"{REFRESH_COOKIE_NAME}=" in cookie_header
    assert "httponly" in cookie_header
    assert "path=/api/v1/auth" in cookie_header
    assert "samesite=lax" in cookie_header
    assert "secure" not in cookie_header
    assert "max-age=" in cookie_header

    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        user = db.scalar(select(User).where(User.email == "stage3-login@example.com"))
        user_session = db.get(UserSession, session_id)
        stored_refresh = db.scalar(
            select(RefreshToken).where(RefreshToken.session_id == session_id)
        )
        assert user is not None
        assert user_session is not None
        assert user_session.user_id == user.id
        assert stored_refresh is not None
        assert stored_refresh.token_hash == hashlib.sha256(
            raw_refresh_token.encode("ascii")
        ).digest()
        assert raw_refresh_token.encode("ascii") not in stored_refresh.token_hash


@pytest.mark.parametrize("origin", ["https://untrusted.example", ""])
def test_login_rejects_unallowlisted_or_missing_origin_without_creating_session(
    api_client,
    db_connection,
    origin,
):
    from app.models.user import User
    from app.models.user_session import UserSession
    from sqlalchemy import func, select

    registered = api_client.post(
        "/api/v1/auth/register",
        json={
            "email": "stage3-origin@example.com",
            "password": "Correct-Horse-42!",
        },
    )
    assert registered.status_code == 201
    user_id = uuid.UUID(registered.json()["id"])

    response = api_client.post(
        "/api/v1/auth/login",
        json={
            "email": "stage3-origin@example.com",
            "password": "Correct-Horse-42!",
        },
        headers={"Origin": origin},
    )

    assert response.status_code == 403
    assert "set-cookie" not in response.headers
    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        assert db.get(User, user_id) is not None
        assert db.scalar(
            select(func.count())
            .select_from(UserSession)
            .where(UserSession.user_id == user_id)
        ) == 0


def test_csrf_bootstrap_returns_only_csrf_proof(api_client):
    from app.config import REFRESH_COOKIE_NAME

    _login_response, raw_refresh_token, login_csrf = _login_with_refresh_cookie(
        api_client,
        "csrf-bootstrap@example.com",
    )
    response = api_client.get("/api/v1/auth/csrf")

    assert response.status_code == 204
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-csrf-token"] == login_csrf
    assert raw_refresh_token not in response.text
    assert raw_refresh_token not in response.headers["x-csrf-token"]
    assert REFRESH_COOKIE_NAME not in response.text
    assert "set-cookie" not in response.headers


def test_refresh_rotates_cookie_and_returns_session_bound_access_token(api_client):
    from app.config import REFRESH_COOKIE_NAME
    from app.core.security import decode_access_token, verify_refresh_csrf_token

    login_response, previous_refresh, previous_csrf = _login_with_refresh_cookie(
        api_client,
        "refresh-success@example.com",
    )
    previous_sid = decode_access_token(login_response.json()["access_token"])["sid"]

    response = api_client.post(
        "/api/v1/auth/refresh",
        headers={"X-CSRF-Token": previous_csrf},
    )

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"access_token", "token_type", "expires_in"}
    assert previous_refresh not in response.text
    current_refresh = api_client.cookies.get(REFRESH_COOKIE_NAME)
    assert current_refresh
    assert current_refresh != previous_refresh
    payload = decode_access_token(body["access_token"])
    assert payload is not None
    assert payload["sid"] == previous_sid
    current_csrf = response.headers["x-csrf-token"]
    assert current_csrf != previous_csrf
    assert verify_refresh_csrf_token(current_refresh, current_csrf)
    cookie_header = response.headers["set-cookie"].lower()
    assert "httponly" in cookie_header
    assert "path=/api/v1/auth" in cookie_header


@pytest.mark.parametrize(
    ("origin", "csrf_header"),
    [
        ("https://untrusted.example", "valid"),
        ("", "valid"),
        ("http://localhost:5173", "invalid"),
        ("http://localhost:5173", "non-ascii"),
    ],
)
def test_invalid_origin_or_csrf_does_not_rotate_or_clear_cookie(
    api_client,
    db_connection,
    origin,
    csrf_header,
):
    from app.config import REFRESH_COOKIE_NAME
    from app.core.security import decode_access_token
    from app.models.refresh_token import RefreshToken
    from sqlalchemy import select

    _login_response, refresh_token, csrf_token = _login_with_refresh_cookie(
        api_client,
        f"invalid-csrf-{uuid.uuid4()}@example.com",
    )
    session_id = uuid.UUID(
        decode_access_token(_login_response.json()["access_token"])["sid"]
    )

    if csrf_header == "valid":
        supplied_csrf = csrf_token
    elif csrf_header == "non-ascii":
        supplied_csrf = b"\xff"
    else:
        supplied_csrf = "wrong-csrf-value"
    response = api_client.post(
        "/api/v1/auth/refresh",
        headers={"Origin": origin, "X-CSRF-Token": supplied_csrf},
    )

    assert response.status_code == 403
    assert "set-cookie" not in response.headers
    assert api_client.cookies.get(REFRESH_COOKIE_NAME) == refresh_token
    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        stored_token = db.scalar(
            select(RefreshToken).where(RefreshToken.session_id == session_id)
        )
        assert stored_token.consumed_at is None


def test_refresh_ignores_query_token_and_clears_invalid_cookie(api_client):
    from app.config import REFRESH_COOKIE_NAME

    response = api_client.post(
        "/api/v1/auth/refresh?refresh_token=query-only-credential",
        headers={"X-CSRF-Token": "irrelevant"},
    )

    assert response.status_code == 401
    assert response.json() == {"detail": "Invalid or expired refresh token."}
    assert "set-cookie" in response.headers
    assert "max-age=0" in response.headers["set-cookie"].lower()
    assert REFRESH_COOKIE_NAME in response.headers["set-cookie"]


def test_invalid_refresh_credential_is_generic_and_clears_cookie(api_client):
    from app.config import REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH
    from app.core.security import create_refresh_csrf_token

    invalid_raw_token = "unknown-refresh-credential"
    api_client.cookies.set(
        REFRESH_COOKIE_NAME,
        invalid_raw_token,
        path=REFRESH_COOKIE_PATH,
    )
    response = api_client.post(
        "/api/v1/auth/refresh",
        headers={"X-CSRF-Token": create_refresh_csrf_token(invalid_raw_token)},
    )

    assert response.status_code == 401
    assert response.json() == {"detail": "Invalid or expired refresh token."}
    cookie_header = response.headers["set-cookie"].lower()
    assert "max-age=0" in cookie_header
    assert f"path={REFRESH_COOKIE_PATH.lower()}" in cookie_header


def test_consumed_refresh_replay_clears_cookie_and_revokes_session_family(
    api_client,
    db_connection,
):
    from app.config import REFRESH_COOKIE_NAME
    from app.core.security import decode_access_token
    from app.models.user_session import UserSession
    from sqlalchemy import select

    login_response, first_refresh, first_csrf = _login_with_refresh_cookie(
        api_client,
        "refresh-replay@example.com",
    )
    session_id = uuid.UUID(
        decode_access_token(login_response.json()["access_token"])["sid"]
    )
    rotated = api_client.post(
        "/api/v1/auth/refresh",
        headers={"X-CSRF-Token": first_csrf},
    )
    assert rotated.status_code == 200

    api_client.cookies.set(
        REFRESH_COOKIE_NAME,
        first_refresh,
        path="/api/v1/auth",
    )
    replay_response = api_client.post(
        "/api/v1/auth/refresh",
        headers={"X-CSRF-Token": first_csrf},
    )

    assert replay_response.status_code == 401
    assert replay_response.json() == {
        "detail": "Invalid or expired refresh token."
    }
    assert "max-age=0" in replay_response.headers["set-cookie"].lower()
    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        session = db.scalar(
            select(UserSession).where(UserSession.id == session_id)
        )
        assert session.revocation_reason == "refresh_reuse"
        assert session.revoked_at is not None


def test_logout_revokes_only_current_session_and_clears_cookie(
    api_client,
    db_connection,
):
    from app.config import REFRESH_COOKIE_NAME
    from app.core.security import decode_access_token
    from app.models.user_session import UserSession
    from app.services.session_service import create_user_session
    login_response, _raw_token, _csrf = _login_with_refresh_cookie(
        api_client,
        "logout-current@example.com",
    )
    payload = decode_access_token(login_response.json()["access_token"])
    current_session_id = uuid.UUID(payload["sid"])
    user_id = uuid.UUID(payload["sub"])
    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        other_session, _other_refresh = create_user_session(db, user_id)
        other_session_id = other_session.id

    response = api_client.post(
        "/api/v1/auth/logout",
        headers={
            "Authorization": f"Bearer {login_response.json()['access_token']}"
        },
    )

    assert response.status_code == 204
    assert response.content == b""
    assert "max-age=0" in response.headers["set-cookie"].lower()
    assert "httponly" in response.headers["set-cookie"].lower()
    assert f"path=/api/v1/auth" in response.headers["set-cookie"].lower()
    assert api_client.cookies.get(REFRESH_COOKIE_NAME) is None
    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        current = db.get(UserSession, current_session_id)
        other = db.get(UserSession, other_session_id)
        assert current.revocation_reason == "logout"
        assert current.revoked_at is not None
        assert other.revoked_at is None

    after_logout = api_client.get(
        "/api/v1/users/me",
        headers={
            "Authorization": f"Bearer {login_response.json()['access_token']}"
        },
    )
    assert after_logout.status_code == 401


def test_logout_all_revokes_all_sessions_and_clears_cookie(
    api_client,
    db_connection,
):
    from app.config import REFRESH_COOKIE_NAME
    from app.core.security import decode_access_token
    from app.models.user_session import UserSession
    from app.services.session_service import create_user_session
    from sqlalchemy import select

    login_response, _raw_token, _csrf = _login_with_refresh_cookie(
        api_client,
        "logout-all@example.com",
    )
    payload = decode_access_token(login_response.json()["access_token"])
    user_id = uuid.UUID(payload["sub"])
    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        create_user_session(db, user_id)

    response = api_client.post(
        "/api/v1/auth/logout-all",
        headers={
            "Authorization": f"Bearer {login_response.json()['access_token']}"
        },
    )

    assert response.status_code == 204
    assert response.content == b""
    assert "max-age=0" in response.headers["set-cookie"].lower()
    assert api_client.cookies.get(REFRESH_COOKIE_NAME) is None
    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        user_sessions = db.scalars(
            select(UserSession).where(UserSession.user_id == user_id)
        ).all()
        assert len(user_sessions) == 2
        assert all(session.revocation_reason == "logout_all" for session in user_sessions)

    after_logout = api_client.get(
        "/api/v1/users/me",
        headers={
            "Authorization": f"Bearer {login_response.json()['access_token']}"
        },
    )
    assert after_logout.status_code == 401


def test_access_token_without_sid_is_rejected(test_engine):
    from app.config import JWT_AUDIENCE, JWT_ISSUER, JWT_SECRET_KEY
    from app.core.security import decode_access_token

    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "iat": now,
            "exp": now + timedelta(minutes=5),
            "type": "access",
            "iss": JWT_ISSUER,
            "aud": JWT_AUDIENCE,
        },
        JWT_SECRET_KEY,
        algorithm="HS256",
    )

    assert decode_access_token(token) is None


def test_current_user_requires_owned_active_session(api_client, db_connection):
    user_id, _session_id, access_token = _create_user_and_session(db_connection)

    response = api_client.get(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )

    assert response.status_code == 200
    assert response.json()["id"] == str(user_id)


def test_current_user_rejects_session_owned_by_another_user(
    api_client,
    db_connection,
):
    first_user_id, _first_session_id, _first_token = _create_user_and_session(
        db_connection
    )
    _second_user_id, second_session_id, _second_token = _create_user_and_session(
        db_connection
    )
    from app.core.security import create_access_token

    mismatched_token = create_access_token(
        subject=str(first_user_id),
        sid=second_session_id,
    )
    response = api_client.get(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {mismatched_token}"},
    )

    assert response.status_code == 401


def test_current_user_rejects_revoked_session(api_client, db_connection):
    from app.models.user_session import UserSession

    _user_id, session_id, access_token = _create_user_and_session(db_connection)
    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        user_session = db.get(UserSession, session_id)
        user_session.revoked_at = datetime.now(timezone.utc)
        user_session.revocation_reason = "logout"
        db.commit()

    response = api_client.get(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )

    assert response.status_code == 401


def test_current_user_rejects_expired_session(api_client, db_connection):
    from app.core.security import create_access_token, hash_password
    from app.models.user import User
    from app.models.user_session import UserSession

    with Session(
        bind=db_connection,
        join_transaction_mode="create_savepoint",
    ) as db:
        user = User(
            email=f"expired-sid-{uuid.uuid4()}@example.com",
            hashed_password=hash_password("test-password-only"),
        )
        db.add(user)
        db.flush()
        user_id = user.id
        now = datetime.now(timezone.utc)
        session_id = uuid.uuid4()
        db.add(
            UserSession(
                id=session_id,
                user_id=user_id,
                created_at=now - timedelta(days=2),
                last_activity_at=now - timedelta(days=2),
                expires_at=now - timedelta(days=1),
            )
        )
        db.commit()

    access_token = create_access_token(subject=str(user_id), sid=session_id)
    response = api_client.get(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )

    assert response.status_code == 401


def test_current_user_rejects_inactive_user_with_active_session(
    api_client,
    db_connection,
):
    _user_id, _session_id, access_token = _create_user_and_session(
        db_connection,
        active=False,
    )

    response = api_client.get(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )

    assert response.status_code == 401
