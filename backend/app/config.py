import hashlib
import hmac
import ipaddress
import os
import re
from pathlib import Path
from urllib.parse import urlsplit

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


def parse_allowed_origins(
    raw_origins: str,
    *,
    allow_local_http: bool = True,
) -> tuple[str, ...]:
    """Parse a strict list of browser origins; paths and wildcards are invalid."""
    if not raw_origins or not raw_origins.strip():
        raise RuntimeError("CORS_ALLOWED_ORIGINS must contain at least one origin.")

    origins: list[str] = []
    for raw_origin in raw_origins.split(","):
        if any(ord(character) < 32 or ord(character) == 127 for character in raw_origin):
            raise RuntimeError("CORS_ALLOWED_ORIGINS contains an invalid origin.")
        candidate = raw_origin.strip(" ")
        if not candidate or "*" in candidate or candidate == "null":
            raise RuntimeError("CORS_ALLOWED_ORIGINS contains an invalid origin.")
        if any(character.isspace() for character in candidate):
            raise RuntimeError("CORS_ALLOWED_ORIGINS contains an invalid origin.")

        try:
            parsed = urlsplit(candidate)
            hostname = parsed.hostname
            port = parsed.port
        except ValueError:
            raise RuntimeError("CORS_ALLOWED_ORIGINS contains an invalid origin.") from None

        if (
            parsed.scheme.lower() not in {"http", "https"}
            or not hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.path
            or parsed.query
            or parsed.fragment
            or "?" in candidate
            or "#" in candidate
            or "%" in parsed.netloc
            or parsed.netloc.endswith(":")
        ):
            raise RuntimeError("CORS_ALLOWED_ORIGINS must contain bare HTTP(S) origins.")

        if port is not None and not 1 <= port <= 65535:
            raise RuntimeError("CORS_ALLOWED_ORIGINS contains an invalid port.")

        try:
            address = ipaddress.ip_address(hostname)
        except ValueError:
            if re.fullmatch(r"[0-9.]+", hostname):
                raise RuntimeError("CORS_ALLOWED_ORIGINS contains an invalid hostname.") from None
            try:
                normalized_host = hostname.encode("idna").decode("ascii").lower()
                normalized_host.encode("ascii").decode("idna")
            except UnicodeError:
                raise RuntimeError("CORS_ALLOWED_ORIGINS contains an invalid hostname.") from None

            dns_name = normalized_host[:-1] if normalized_host.endswith(".") else normalized_host
            labels = dns_name.split(".")
            if (
                not dns_name
                or len(dns_name) > 253
                or any(
                    not label
                    or len(label) > 63
                    or re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?", label) is None
                    for label in labels
                )
            ):
                raise RuntimeError("CORS_ALLOWED_ORIGINS contains an invalid hostname.")
        else:
            normalized_host = str(address)

        if parsed.scheme.lower() == "http":
            try:
                is_loopback = normalized_host == "localhost" or ipaddress.ip_address(
                    normalized_host
                ).is_loopback
            except ValueError:
                is_loopback = False
            if not is_loopback or not allow_local_http:
                raise RuntimeError("HTTP origins are allowed only for localhost development.")

        host_for_origin = (
            f"[{normalized_host}]" if ":" in normalized_host else normalized_host
        )
        if port is not None and not (
            (parsed.scheme.lower() == "http" and port == 80)
            or (parsed.scheme.lower() == "https" and port == 443)
        ):
            host_for_origin = f"{host_for_origin}:{port}"
        normalized_origin = f"{parsed.scheme.lower()}://{host_for_origin}"
        if normalized_origin not in origins:
            origins.append(normalized_origin)

    if not origins:
        raise RuntimeError("CORS_ALLOWED_ORIGINS must contain at least one origin.")
    return tuple(origins)


def parse_boolean_setting(raw_value: str, setting_name: str) -> bool:
    normalized = raw_value.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise RuntimeError(f"{setting_name} must be a boolean value.")


def validate_refresh_cookie_configuration(secure: bool, same_site: str) -> None:
    normalized_same_site = same_site.strip().lower()
    if normalized_same_site not in {"lax", "strict", "none"}:
        raise RuntimeError("REFRESH_COOKIE_SAMESITE must be Lax, Strict, or None.")
    if normalized_same_site == "none" and not secure:
        raise RuntimeError("REFRESH_COOKIE_SAMESITE=None requires a Secure cookie.")


def parse_application_environment(environment: str | None) -> str:
    if not environment or not environment.strip():
        raise RuntimeError("APP_ENV must be explicitly set to development, test, or production.")
    normalized = environment.strip().lower()
    if normalized not in {"development", "test", "production"}:
        raise RuntimeError("APP_ENV must be explicitly set to development, test, or production.")
    return normalized


def validate_application_security_configuration(
    environment: str,
    origins: tuple[str, ...],
    cookie_secure: bool,
) -> None:
    if environment not in {"development", "test", "production"}:
        raise RuntimeError("APP_ENV must be development, test, or production.")
    if environment != "production":
        return
    if not cookie_secure:
        raise RuntimeError("Refresh cookies must be Secure in production.")
    for origin in origins:
        hostname = urlsplit(origin).hostname
        try:
            address = ipaddress.ip_address(hostname or "")
        except ValueError:
            try:
                normalized_hostname = (
                    (hostname or "").encode("idna").decode("ascii").lower().rstrip(".")
                )
            except UnicodeError:
                normalized_hostname = ""
            is_loopback = (
                normalized_hostname == "localhost"
                or normalized_hostname.endswith(".localhost")
            )
        else:
            is_loopback = address.is_loopback or (
                address.ipv4_mapped is not None and address.ipv4_mapped.is_loopback
            )
        if is_loopback:
            raise RuntimeError("Production CORS origins must not use localhost.")


def derive_csrf_signing_key(secret: str) -> bytes:
    """Derive a purpose-specific HMAC key using explicit key separation."""
    return hmac.new(
        secret.encode("utf-8"),
        b"ASHRAYA:csrf-signing:v1",
        hashlib.sha256,
    ).digest()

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

APP_ENV = parse_application_environment(os.getenv("APP_ENV"))
_default_origins = "" if APP_ENV == "production" else "http://localhost:5173"
ALLOWED_ORIGINS = parse_allowed_origins(
    os.getenv("CORS_ALLOWED_ORIGINS", _default_origins),
    allow_local_http=APP_ENV != "production",
)
REFRESH_COOKIE_NAME = "ashraya_refresh"
REFRESH_COOKIE_PATH = "/api/v1/auth"
_default_cookie_secure = "false" if APP_ENV == "development" else "true"
REFRESH_COOKIE_SECURE = parse_boolean_setting(
    os.getenv("REFRESH_COOKIE_SECURE", _default_cookie_secure),
    "REFRESH_COOKIE_SECURE",
)
REFRESH_COOKIE_SAMESITE = os.getenv("REFRESH_COOKIE_SAMESITE", "lax").strip().lower()
validate_refresh_cookie_configuration(
    REFRESH_COOKIE_SECURE,
    REFRESH_COOKIE_SAMESITE,
)
validate_application_security_configuration(
    APP_ENV,
    ALLOWED_ORIGINS,
    REFRESH_COOKIE_SECURE,
)
CSRF_SIGNING_KEY = derive_csrf_signing_key(JWT_SECRET_KEY)
