import os
import re
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parents[2]

load_dotenv(BASE_DIR / ".env")

# PostgreSQL configuration
POSTGRES_DB = os.getenv("POSTGRES_DB")
POSTGRES_USER = os.getenv("POSTGRES_USER")
POSTGRES_PASSWORD = os.getenv("POSTGRES_PASSWORD")
POSTGRES_PORT = os.getenv("POSTGRES_PORT", "5433")

# JWT configuration
JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
JWT_ALLOWED_ALGORITHMS = frozenset({"HS256"})
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256").strip()
JWT_ISSUER = os.getenv("JWT_ISSUER", "ashraya-api").strip()
JWT_AUDIENCE = os.getenv("JWT_AUDIENCE", "ashraya-client").strip()
MAX_ACCESS_TOKEN_EXPIRE_MINUTES = 24 * 60
MAX_SESSION_ABSOLUTE_LIFETIME_DAYS = 30


def validate_jwt_configuration(
    secret: str | None,
    algorithm: str,
    expiration_minutes: int,
    issuer: str,
    audience: str,
) -> None:
    """Fail startup when JWT settings are missing, unsafe, or inconsistent."""
    if not secret or len(secret) < 32 or secret != secret.strip():
        raise RuntimeError(
            "JWT_SECRET_KEY must contain at least 32 non-padded characters."
        )

    normalized_secret = re.sub(r"[^a-z0-9]", "", secret.casefold())
    placeholder_values = {
        "changeme",
        "example",
        "insecure",
        "password",
        "replacewithasecret",
        "secret",
        "testsecret",
        "yourjwtsecret",
        "yoursecretkey",
    }
    if any(value in normalized_secret for value in placeholder_values) or len(
        set(secret)
    ) < 8:
        raise RuntimeError(
            "JWT_SECRET_KEY must not be a placeholder or low-variation value."
        )

    if any(
        all(character == normalized_secret[index % period] for index, character in enumerate(normalized_secret))
        for period in range(1, min(len(normalized_secret) // 2, 16) + 1)
    ):
        raise RuntimeError("JWT_SECRET_KEY must not contain a short repeated pattern.")

    if algorithm not in JWT_ALLOWED_ALGORITHMS:
        raise RuntimeError("JWT_ALGORITHM is not in the supported algorithm allowlist.")

    if not 1 <= expiration_minutes <= MAX_ACCESS_TOKEN_EXPIRE_MINUTES:
        raise RuntimeError(
            "ACCESS_TOKEN_EXPIRE_MINUTES must be between 1 and "
            f"{MAX_ACCESS_TOKEN_EXPIRE_MINUTES}."
        )

    if not issuer or not audience:
        raise RuntimeError("JWT_ISSUER and JWT_AUDIENCE must be configured.")


def validate_session_lifetime_configuration(
    session_lifetime_days: int,
    refresh_token_lifetime_days: int,
) -> None:
    """Ensure refresh-token lifetime cannot exceed absolute session lifetime."""
    if not 1 <= session_lifetime_days <= MAX_SESSION_ABSOLUTE_LIFETIME_DAYS:
        raise RuntimeError(
            "SESSION_ABSOLUTE_LIFETIME_DAYS must be between 1 and "
            f"{MAX_SESSION_ABSOLUTE_LIFETIME_DAYS}."
        )

    if not 1 <= refresh_token_lifetime_days <= session_lifetime_days:
        raise RuntimeError(
            "REFRESH_TOKEN_LIFETIME_DAYS must be positive and no greater than "
            "SESSION_ABSOLUTE_LIFETIME_DAYS."
        )


_raw_access_token_expiration = os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "30")
try:
    ACCESS_TOKEN_EXPIRE_MINUTES = int(_raw_access_token_expiration)
except (TypeError, ValueError):
    raise RuntimeError("ACCESS_TOKEN_EXPIRE_MINUTES must be an integer.") from None

_raw_session_lifetime = os.getenv("SESSION_ABSOLUTE_LIFETIME_DAYS", "30")
_raw_refresh_token_lifetime = os.getenv(
    "REFRESH_TOKEN_LIFETIME_DAYS",
    _raw_session_lifetime,
)
try:
    SESSION_ABSOLUTE_LIFETIME_DAYS = int(_raw_session_lifetime)
    REFRESH_TOKEN_LIFETIME_DAYS = int(_raw_refresh_token_lifetime)
except (TypeError, ValueError):
    raise RuntimeError("Session and refresh-token lifetimes must be integers.") from None

if not all([POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD]):
    raise RuntimeError(
        "Database configuration missing. Check the root .env file."
    )

validate_jwt_configuration(
    JWT_SECRET_KEY,
    JWT_ALGORITHM,
    ACCESS_TOKEN_EXPIRE_MINUTES,
    JWT_ISSUER,
    JWT_AUDIENCE,
)
validate_session_lifetime_configuration(
    SESSION_ABSOLUTE_LIFETIME_DAYS,
    REFRESH_TOKEN_LIFETIME_DAYS,
)
