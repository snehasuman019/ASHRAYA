from datetime import timedelta

from sqlalchemy.orm import Session


def _register(client, email="roommate@example.com", password="Correct-Horse-42!"):
    return client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password},
    )


def _insert_inactive_user(connection, email="inactive@example.com"):
    from app.core.security import hash_password
    from app.models.user import User

    with Session(
        bind=connection,
        join_transaction_mode="create_savepoint",
    ) as session:
        user = User(
            email=email,
            hashed_password=hash_password("Correct-Horse-42!"),
            is_active=False,
        )
        session.add(user)
        session.flush()
        user_id = user.id
        session.commit()
        return user_id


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
    from app.core.security import create_access_token

    expired_token = create_access_token(
        subject="11111111-1111-4111-8111-111111111111",
        expires_delta=timedelta(seconds=-1),
    )
    response = api_client.get(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {expired_token}"},
    )

    assert response.status_code == 401


def test_inactive_user_is_rejected(api_client, db_connection):
    from app.core.security import create_access_token

    user_id = _insert_inactive_user(db_connection)
    token = create_access_token(subject=str(user_id))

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
