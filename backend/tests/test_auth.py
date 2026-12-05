from datetime import datetime, timedelta, timezone

import jwt
import pytest
from argon2 import PasswordHasher
from sqlalchemy import select
from sqlalchemy.orm import Session


def _register(client, email="roommate@example.com", password="Correct-Horse-42!"):
    return client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password},
    )


def _insert_inactive_user(connection, email="inactive@example.com"):
    from app.core.security import hash_password
    from app.models.user import User
    from app.services.session_service import create_user_session

    with Session(
        bind=connection,
        join_transaction_mode="create_savepoint",
    ) as session:
        user = User(
            email=email,
            hashed_password=hash_password("Correct-Horse-42!"),
            is_active=True,
        )
        session.add(user)
        session.flush()
        user_id = user.id
        session.commit()
        create_user_session(session, user_id)
        user.is_active = False
        session.commit()
        return user_id


def _signed_access_token(**overrides):
    from app.config import JWT_AUDIENCE, JWT_ISSUER, JWT_SECRET_KEY

    now = datetime.now(timezone.utc)
    payload = {
        "sub": "11111111-1111-4111-8111-111111111111",
        "sid": "22222222-2222-4222-8222-222222222222",
        "iat": now,
        "exp": now + timedelta(minutes=5),
        "type": "access",
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
    }
    payload.update(overrides)
    return jwt.encode(payload, JWT_SECRET_KEY, algorithm="HS256")


def _insert_user_with_old_password_hash(connection, email="old-hash@example.com"):
    from app.models.user import User

    old_hasher = PasswordHasher(time_cost=1, memory_cost=1024, parallelism=1)
    with Session(
        bind=connection,
        join_transaction_mode="create_savepoint",
    ) as session:
        user = User(
            email=email,
            hashed_password=old_hasher.hash("Correct-Horse-42!"),
        )
        session.add(user)
        session.flush()
        session.commit()
        return user.id


def test_user_registration(api_client):
    response = _register(api_client)

    assert response.status_code == 201
    body = response.json()
    assert body["email"] == "roommate@example.com"
    assert body["is_active"] is True
    assert body["is_verified"] is False
    assert "hashed_password" not in body


def test_duplicate_email_registration(api_client):
    first = _register(api_client)
    second = _register(api_client)

    assert first.status_code == 201
    assert second.status_code == 409


def test_invalid_registration_data(api_client):
    response = api_client.post(
        "/api/v1/auth/register",
        json={"email": "not-an-email", "password": "short"},
    )

    assert response.status_code == 422


def test_successful_login(api_client):
    assert _register(api_client).status_code == 201

    response = api_client.post(
        "/api/v1/auth/login",
        json={"email": "roommate@example.com", "password": "Correct-Horse-42!"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["access_token"]
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 1800


def test_login_with_incorrect_password(api_client):
    assert _register(api_client).status_code == 201

    response = api_client.post(
        "/api/v1/auth/login",
        json={"email": "roommate@example.com", "password": "Wrong-password-42!"},
    )

    assert response.status_code == 401


def test_login_with_unknown_email(api_client):
    response = api_client.post(
        "/api/v1/auth/login",
        json={"email": "unknown@example.com", "password": "Correct-Horse-42!"},
    )

    assert response.status_code == 401


def test_invalid_jwt_is_rejected(api_client):
    response = api_client.get(
        "/api/v1/users/me",
        headers={"Authorization": "Bearer not-a-valid-jwt"},
    )

    assert response.status_code == 401


def test_expired_jwt_is_rejected(api_client):
    expired_token = _signed_access_token(
        exp=datetime.now(timezone.utc) - timedelta(seconds=1),
    )
    response = api_client.get(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {expired_token}"},
    )

    assert response.status_code == 401


def test_inactive_user_is_rejected(api_client, db_connection):
    from app.core.security import create_access_token
    from app.models.user_session import UserSession
    from sqlalchemy import select

    user_id = _insert_inactive_user(db_connection)
    session_id = db_connection.scalar(
        select(UserSession.id).where(UserSession.user_id == user_id)
    )
    token = create_access_token(subject=str(user_id), sid=session_id)

    response = api_client.get(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 401


def test_users_me_requires_authentication(api_client):
    response = api_client.get("/api/v1/users/me")

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_users_me_returns_authenticated_user(api_client):
    registered = _register(api_client)
    assert registered.status_code == 201

    login = api_client.post(
        "/api/v1/auth/login",
        json={"email": "roommate@example.com", "password": "Correct-Horse-42!"},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]

    response = api_client.get(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == registered.json()["id"]
    assert body["email"] == "roommate@example.com"
    assert "hashed_password" not in body


def test_access_token_contains_and_decodes_required_claims(api_client):
    from app.config import JWT_AUDIENCE, JWT_ISSUER
    from app.core.security import decode_access_token

    assert _register(api_client).status_code == 201
    response = api_client.post(
        "/api/v1/auth/login",
        json={"email": "roommate@example.com", "password": "Correct-Horse-42!"},
    )

    assert response.status_code == 200
    payload = decode_access_token(response.json()["access_token"])
    assert payload is not None
    assert payload["sub"]
    assert payload["sid"]
    assert payload["exp"]
    assert payload["iat"]
    assert payload["type"] == "access"
    assert payload["iss"] == JWT_ISSUER
    assert payload["aud"] == JWT_AUDIENCE


@pytest.mark.parametrize("claim", ["sub", "sid", "exp", "iat", "type", "iss", "aud"])
def test_access_token_rejects_missing_required_claim(api_client, claim):
    from app.core.security import decode_access_token

    token = _signed_access_token()
    payload = jwt.decode(token, options={"verify_signature": False})
    del payload[claim]
    from app.config import JWT_SECRET_KEY

    incomplete_token = jwt.encode(payload, JWT_SECRET_KEY, algorithm="HS256")

    assert decode_access_token(incomplete_token) is None


def test_access_token_rejects_wrong_issuer(api_client):
    from app.core.security import decode_access_token

    assert decode_access_token(_signed_access_token(iss="other-service")) is None


def test_access_token_rejects_wrong_audience(api_client):
    from app.core.security import decode_access_token

    assert decode_access_token(_signed_access_token(aud="other-client")) is None


def test_access_token_rejects_wrong_signing_key(api_client):
    from app.core.security import decode_access_token

    from app.config import JWT_AUDIENCE, JWT_ISSUER

    now = datetime.now(timezone.utc)
    invalid_signature = jwt.encode(
        {
            "sub": "11111111-1111-4111-8111-111111111111",
            "iat": now,
            "exp": now + timedelta(minutes=5),
            "type": "access",
            "iss": JWT_ISSUER,
            "aud": JWT_AUDIENCE,
        },
        "different-signing-secret-that-is-long-enough",
        algorithm="HS256",
    )

    assert decode_access_token(invalid_signature) is None


def test_access_token_rejects_non_allowlisted_algorithm(api_client):
    from app.config import JWT_AUDIENCE, JWT_ISSUER, JWT_SECRET_KEY
    from app.core.security import decode_access_token

    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": "11111111-1111-4111-8111-111111111111",
            "iat": now,
            "exp": now + timedelta(minutes=5),
            "type": "access",
            "iss": JWT_ISSUER,
            "aud": JWT_AUDIENCE,
        },
        JWT_SECRET_KEY,
        algorithm="HS512",
    )

    assert decode_access_token(token) is None


def test_access_token_rejects_wrong_type(api_client):
    from app.core.security import decode_access_token

    assert decode_access_token(_signed_access_token(type="refresh")) is None


def test_access_token_rejects_excessive_custom_lifetime():
    from app.config import MAX_ACCESS_TOKEN_EXPIRE_MINUTES
    from app.core.security import create_access_token

    with pytest.raises(ValueError):
        create_access_token(
            "11111111-1111-4111-8111-111111111111",
            sid="22222222-2222-4222-8222-222222222222",
            expires_delta=timedelta(minutes=MAX_ACCESS_TOKEN_EXPIRE_MINUTES + 1),
        )


def test_access_token_accepts_shorter_custom_lifetime():
    from app.core.security import create_access_token, decode_access_token

    token = create_access_token(
        "11111111-1111-4111-8111-111111111111",
        sid="22222222-2222-4222-8222-222222222222",
        expires_delta=timedelta(minutes=5),
    )

    payload = decode_access_token(token)
    assert payload is not None
    assert 0 < payload["exp"] - payload["iat"] <= 5 * 60


@pytest.mark.parametrize(
    ("secret", "algorithm", "expiration", "issuer", "audience"),
    [
        ("short", "HS256", 30, "issuer", "audience"),
        ("x" * 48, "HS384", 30, "issuer", "audience"),
        ("a" * 48, "HS256", 30, "issuer", "audience"),
        ("abcdefgh" * 4, "HS256", 30, "issuer", "audience"),
        ("your-secret-key-your-secret-key-123456789", "HS256", 30, "issuer", "audience"),
        ("safe-secret-value-that-has-adequate-length-123", "HS256", 0, "issuer", "audience"),
        ("safe-secret-value-that-has-adequate-length-123", "HS256", 1441, "issuer", "audience"),
        ("safe-secret-value-that-has-adequate-length-123", "HS256", 30, "", "audience"),
        ("safe-secret-value-that-has-adequate-length-123", "HS256", 30, "issuer", ""),
    ],
)
def test_jwt_configuration_rejects_unsafe_values(
    secret,
    algorithm,
    expiration,
    issuer,
    audience,
):
    from app.config import validate_jwt_configuration

    with pytest.raises(RuntimeError):
        validate_jwt_configuration(secret, algorithm, expiration, issuer, audience)


def test_jwt_configuration_accepts_supported_values():
    from app.config import validate_jwt_configuration

    validate_jwt_configuration(
        "valid-high-entropy-random-key-value-123456789",
        "HS256",
        30,
        "ashraya-api",
        "ashraya-client",
    )


def test_login_rehashes_outdated_password_hash(api_client, db_connection):
    from app.core.security import needs_rehash, verify_password
    from app.models.user import User

    user_id = _insert_user_with_old_password_hash(db_connection)
    old_hash = db_connection.scalar(
        select(User.hashed_password).where(User.id == user_id)
    )
    assert needs_rehash(old_hash)

    response = api_client.post(
        "/api/v1/auth/login",
        json={"email": "old-hash@example.com", "password": "Correct-Horse-42!"},
    )

    new_hash = db_connection.scalar(
        select(User.hashed_password).where(User.id == user_id)
    )
    assert response.status_code == 200
    assert new_hash != old_hash
    assert verify_password("Correct-Horse-42!", new_hash)
    assert not needs_rehash(new_hash)


def test_failed_login_does_not_rehash_password(api_client, db_connection):
    from app.core.security import needs_rehash
    from app.models.user import User

    user_id = _insert_user_with_old_password_hash(db_connection)
    old_hash = db_connection.scalar(
        select(User.hashed_password).where(User.id == user_id)
    )
    assert needs_rehash(old_hash)

    response = api_client.post(
        "/api/v1/auth/login",
        json={"email": "old-hash@example.com", "password": "Wrong-password-42!"},
    )

    new_hash = db_connection.scalar(
        select(User.hashed_password).where(User.id == user_id)
    )
    assert response.status_code == 401
    assert new_hash == old_hash
