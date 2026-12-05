import base64
import hashlib
import hmac
from datetime import datetime, timedelta, timezone
import uuid

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError, VerifyMismatchError
from jwt.exceptions import InvalidTokenError

from app.config import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    CSRF_SIGNING_KEY,
    JWT_ALGORITHM,
    JWT_AUDIENCE,
    JWT_ISSUER,
    JWT_SECRET_KEY,
    MAX_ACCESS_TOKEN_EXPIRE_MINUTES,
)


# Password hashing
password_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    return password_hasher.hash(password)


def verify_password(
    plain_password: str,
    hashed_password: str,
) -> bool:
    try:
        return password_hasher.verify(
            hashed_password,
            plain_password,
        )
    except (VerifyMismatchError, VerificationError):
        return False


def needs_rehash(hashed_password: str) -> bool:
    return password_hasher.check_needs_rehash(hashed_password)


# JWT access token generation
def create_access_token(
    subject: str,
    sid: uuid.UUID | str,
    expires_delta: timedelta | None = None,
) -> str:
    now = datetime.now(timezone.utc)

    if expires_delta is None:
        expires_delta = timedelta(
            minutes=ACCESS_TOKEN_EXPIRE_MINUTES
        )

    if expires_delta <= timedelta(0):
        raise ValueError("Access-token lifetime must be positive.")
    if expires_delta > timedelta(minutes=MAX_ACCESS_TOKEN_EXPIRE_MINUTES):
        raise ValueError("Access-token lifetime exceeds the configured maximum.")

    expire = now + expires_delta

    try:
        session_id = str(uuid.UUID(str(sid)))
    except (ValueError, TypeError, AttributeError):
        raise ValueError("Access-token session ID must be a valid UUID.") from None

    payload = {
        "sub": subject,
        "sid": session_id,
        "iat": now,
        "exp": expire,
        "type": "access",
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
    }

    return jwt.encode(
        payload,
        JWT_SECRET_KEY,
        algorithm=JWT_ALGORITHM,
    )


# JWT access token verification
def decode_access_token(token: str) -> dict | None:
    try:
        payload = jwt.decode(
            token,
            JWT_SECRET_KEY,
            algorithms=[JWT_ALGORITHM],
            issuer=JWT_ISSUER,
            audience=JWT_AUDIENCE,
            options={
                "require": ["sub", "sid", "exp", "iat", "type", "iss", "aud"],
            },
        )

        if not isinstance(payload, dict) or payload.get("type") != "access":
            return None

        if not isinstance(payload.get("sub"), str) or not payload["sub"].strip():
            return None

        if not isinstance(payload.get("sid"), str):
            return None
        try:
            uuid.UUID(payload["sid"])
        except (ValueError, TypeError, AttributeError):
            return None

        return payload

    except InvalidTokenError:
        return None


def create_refresh_csrf_token(raw_refresh_token: str) -> str:
    """Create a purpose-bound CSRF proof for one HttpOnly refresh cookie."""
    if not isinstance(raw_refresh_token, str) or not raw_refresh_token:
        raise ValueError("A refresh-cookie value is required.")
    try:
        refresh_bytes = raw_refresh_token.encode("ascii")
    except UnicodeEncodeError:
        raise ValueError("Refresh-cookie value must be ASCII.") from None

    digest = hmac.new(
        CSRF_SIGNING_KEY,
        b"ASHRAYA:refresh-cookie-csrf:v1\x00" + refresh_bytes,
        hashlib.sha256,
    ).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def verify_refresh_csrf_token(
    raw_refresh_token: str,
    supplied_csrf_token: str | None,
) -> bool:
    if not isinstance(supplied_csrf_token, str) or len(supplied_csrf_token) > 128:
        return False
    try:
        expected = create_refresh_csrf_token(raw_refresh_token)
        supplied_bytes = supplied_csrf_token.encode("ascii")
    except ValueError:
        return False
    except UnicodeEncodeError:
        return False
    return hmac.compare_digest(expected.encode("ascii"), supplied_bytes)
