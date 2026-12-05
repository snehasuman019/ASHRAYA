"""Shared fixtures for isolated PostgreSQL API tests."""

import os

# Set this before importing anything from app: config.py calls load_dotenv.
os.environ["PYTHON_DOTENV_DISABLED"] = "1"

import ipaddress
import secrets
import socket
import sys
from pathlib import Path
from typing import Iterator

import pytest


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

TEST_DATABASE_NAME = "ashraya_test"
TEST_DATABASE_USER = "ashraya_test"
TEST_DATABASE_IMAGE = "postgres:16-alpine"


def _assert_loopback_target(host: str, port: int, database: str) -> None:
    """Fail closed unless the target is the disposable test database."""
    if database != TEST_DATABASE_NAME:
        raise RuntimeError("Refusing to connect: database is not the ASHRAYA test database.")

    if port == 5432 or not 1 <= port <= 65535:
        raise RuntimeError("Refusing to connect: test database port is unsafe.")

    if host not in {"localhost", "127.0.0.1", "::1"}:
        raise RuntimeError("Refusing to connect: test database host is not loopback.")

    try:
        addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise RuntimeError("Refusing to connect: loopback host could not be resolved.") from exc

    resolved_addresses = {entry[4][0] for entry in addresses}
    if not resolved_addresses or any(
        not ipaddress.ip_address(address).is_loopback
        for address in resolved_addresses
    ):
        raise RuntimeError("Refusing to connect: host resolves outside loopback.")


@pytest.fixture(scope="session")
def test_engine():
    """Start a disposable PostgreSQL container and migrate only that database."""
    from testcontainers.postgres import PostgresContainer

    test_password = secrets.token_urlsafe(32)
    container = PostgresContainer(
        TEST_DATABASE_IMAGE,
        username=TEST_DATABASE_USER,
        password=test_password,
        dbname=TEST_DATABASE_NAME,
        driver="psycopg",
    )
    container.start()

    engine = None
    try:
        mapped_port = int(container.get_exposed_port(5432))
        _assert_loopback_target("localhost", mapped_port, TEST_DATABASE_NAME)

        # config.py reads only these explicit, test-scoped values. dotenv has
        # already been disabled above, before importing the application.
        os.environ.update(
            {
                "POSTGRES_DB": TEST_DATABASE_NAME,
                "POSTGRES_USER": TEST_DATABASE_USER,
                "POSTGRES_PASSWORD": test_password,
                "POSTGRES_PORT": str(mapped_port),
                "JWT_SECRET_KEY": secrets.token_urlsafe(48),
                "JWT_ALGORITHM": "HS256",
                "ACCESS_TOKEN_EXPIRE_MINUTES": "30",
                "SESSION_ABSOLUTE_LIFETIME_DAYS": "30",
                "REFRESH_TOKEN_LIFETIME_DAYS": "30",
                "APP_ENV": "test",
                "CORS_ALLOWED_ORIGINS": "http://localhost:5173",
                "REFRESH_COOKIE_SECURE": "false",
                "REFRESH_COOKIE_SAMESITE": "lax",
            }
        )

        from app.database import engine as application_engine
        from sqlalchemy import text
        from alembic import command
        from alembic.config import Config

        engine = application_engine
        target = engine.url
        if target.drivername != "postgresql+psycopg":
            raise RuntimeError("Refusing to connect: unexpected test database driver.")
        if target.host != "localhost" or target.port != mapped_port:
            raise RuntimeError("Refusing to connect: application engine does not target the test container.")
        _assert_loopback_target(target.host, target.port, target.database)

        # Verify the actual server/database before Alembic or tests write anything.
        with engine.connect() as connection:
            actual_database = connection.scalar(text("SELECT current_database()"))
        if actual_database != TEST_DATABASE_NAME:
            raise RuntimeError("Refusing to continue: connected server is not the test database.")

        alembic_config = Config(str(BACKEND_DIR / "alembic.ini"))
        command.upgrade(alembic_config, "head")

        yield engine
    finally:
        if engine is not None:
            engine.dispose()
        container.stop()


@pytest.fixture
def db_connection(test_engine):
    """Give each test an outer transaction that is rolled back at teardown."""
    connection = test_engine.connect()
    outer_transaction = connection.begin()
    try:
        yield connection
    finally:
        if outer_transaction.is_active:
            outer_transaction.rollback()
        connection.close()


@pytest.fixture(scope="session")
def fastapi_app(test_engine):
    # Import only after the container and safe environment settings are ready.
    from app.main import app

    return app


@pytest.fixture
def api_client(fastapi_app, db_connection):
    from fastapi.testclient import TestClient
    from sqlalchemy.orm import Session

    from app.database import get_db

    original_overrides = dict(fastapi_app.dependency_overrides)

    def override_get_db() -> Iterator[Session]:
        with Session(
            bind=db_connection,
            join_transaction_mode="create_savepoint",
        ) as session:
            yield session

    fastapi_app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(
            fastapi_app,
            headers={"Origin": "http://localhost:5173"},
        ) as client:
            yield client
    finally:
        fastapi_app.dependency_overrides.clear()
        fastapi_app.dependency_overrides.update(original_overrides)
