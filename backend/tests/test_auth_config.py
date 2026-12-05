import pytest


@pytest.mark.parametrize(
    "raw_origins",
    [
        "",
        "*",
        "https://*",
        "https://*.example.com",
        "null",
        "http://example.com",
        "https://example.com/path",
        "https://user@example.com",
        "https://example.com?query=1",
        "https://example.com?",
        "https://example.com#fragment",
        "https://example.com#",
        "https://example.com bad",
        "https://example.com\tbad",
        "https://example.com\nbad",
        "https://_service.example.com",
        "https://-bad.example.com",
        "https://bad..example.com",
        "https://xn--.example.com",
        "https://example.com:abc",
        "https://example.com:0",
        "https://example.com:65536",
        "https://example.com:",
        "https://999.1.1.1",
        "ftp://example.com",
    ],
)
def test_allowed_origins_reject_invalid_values(test_engine, raw_origins):
    from app.config import parse_allowed_origins

    with pytest.raises(RuntimeError):
        parse_allowed_origins(raw_origins)


def test_allowed_origins_accept_exact_https_and_localhost_origins(test_engine):
    from app.config import parse_allowed_origins

    assert parse_allowed_origins(
        " http://localhost:5173, https://app.example.com:443 "
    ) == ("http://localhost:5173", "https://app.example.com")


def test_allowed_origins_deduplicate_canonical_origins(test_engine):
    from app.config import parse_allowed_origins

    assert parse_allowed_origins(
        "https://app.example.com,https://app.example.com:443"
    ) == ("https://app.example.com",)


@pytest.mark.parametrize("raw_value", ["maybe", "", "enabled"])
def test_boolean_cookie_setting_rejects_invalid_values(test_engine, raw_value):
    from app.config import parse_boolean_setting

    with pytest.raises(RuntimeError):
        parse_boolean_setting(raw_value, "REFRESH_COOKIE_SECURE")


def test_cookie_configuration_requires_secure_for_samesite_none(test_engine):
    from app.config import validate_refresh_cookie_configuration

    with pytest.raises(RuntimeError):
        validate_refresh_cookie_configuration(False, "none")

    validate_refresh_cookie_configuration(True, "none")
    validate_refresh_cookie_configuration(False, "lax")


def test_production_requires_secure_cookies_and_nonlocal_origins(test_engine):
    from app.config import (
        parse_allowed_origins,
        validate_application_security_configuration,
    )

    production_origins = parse_allowed_origins("https://app.example.com")
    validate_application_security_configuration(
        "production",
        production_origins,
        cookie_secure=True,
    )

    with pytest.raises(RuntimeError):
        validate_application_security_configuration(
            "production",
            production_origins,
            cookie_secure=False,
        )
    with pytest.raises(RuntimeError):
        validate_application_security_configuration(
            "production",
            parse_allowed_origins("https://localhost"),
            cookie_secure=True,
        )
    with pytest.raises(RuntimeError):
        parse_allowed_origins(
            "http://localhost:5173",
            allow_local_http=False,
        )


@pytest.mark.parametrize(
    "origin",
    [
        "https://localhost",
        "https://localhost.",
        "https://app.localhost",
        "https://127.0.0.1",
        "https://[::1]",
        "https://[::ffff:127.0.0.1]",
    ],
)
def test_production_rejects_localhost_aliases_and_loopback_ips(test_engine, origin):
    from app.config import (
        parse_allowed_origins,
        validate_application_security_configuration,
    )

    origins = parse_allowed_origins(origin, allow_local_http=False)
    with pytest.raises(RuntimeError):
        validate_application_security_configuration(
            "production",
            origins,
            cookie_secure=True,
        )


@pytest.mark.parametrize(
    "origin",
    ["https://example.com", "https://my-localhost-app.com"],
)
def test_production_accepts_public_domains_containing_localhost(test_engine, origin):
    from app.config import (
        parse_allowed_origins,
        validate_application_security_configuration,
    )

    validate_application_security_configuration(
        "production",
        parse_allowed_origins(origin, allow_local_http=False),
        cookie_secure=True,
    )


@pytest.mark.parametrize("environment", [None, "", "staging", "prod"])
def test_application_environment_requires_explicit_valid_value(
    test_engine,
    environment,
):
    from app.config import parse_application_environment

    with pytest.raises(RuntimeError):
        parse_application_environment(environment)


@pytest.mark.parametrize(
    ("environment", "expected"),
    [
        ("development", "development"),
        ("test", "test"),
        ("production", "production"),
        (" DEVELOPMENT ", "development"),
    ],
)
def test_application_environment_accepts_explicit_modes(
    test_engine,
    environment,
    expected,
):
    from app.config import parse_application_environment

    assert parse_application_environment(environment) == expected


def test_development_environment_allows_local_http_configuration(test_engine):
    from app.config import (
        parse_allowed_origins,
        parse_application_environment,
        validate_application_security_configuration,
    )

    environment = parse_application_environment("development")
    origins = parse_allowed_origins(
        "http://localhost:5173",
        allow_local_http=environment != "production",
    )
    validate_application_security_configuration(
        environment,
        origins,
        cookie_secure=False,
    )


def test_production_requires_an_explicit_origin_list(test_engine):
    from app.config import parse_allowed_origins

    with pytest.raises(RuntimeError):
        parse_allowed_origins("")


def test_csrf_signing_key_uses_domain_separated_hmac(test_engine):
    from app.config import derive_csrf_signing_key

    jwt_secret = "test-only-jwt-key-never-used-as-a-real-secret"
    csrf_key = derive_csrf_signing_key(jwt_secret)

    assert len(csrf_key) == 32
    assert csrf_key != jwt_secret.encode("utf-8")
    assert csrf_key == derive_csrf_signing_key(jwt_secret)


def test_cors_preflight_allows_only_explicit_credentialed_origin(api_client):
    allowed = api_client.options(
        "/api/v1/auth/refresh",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,x-csrf-token",
        },
    )

    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert allowed.headers["access-control-allow-credentials"] == "true"
    assert "x-csrf-token" in allowed.headers["access-control-allow-headers"].lower()

    rejected = api_client.options(
        "/api/v1/auth/refresh",
        headers={
            "Origin": "https://untrusted.example",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "x-csrf-token",
        },
    )

    assert rejected.status_code == 400
    assert "access-control-allow-origin" not in rejected.headers

    normal_response = api_client.get("/health")
    assert normal_response.status_code == 200
    assert normal_response.headers["access-control-allow-credentials"] == "true"
    assert "x-csrf-token" in normal_response.headers[
        "access-control-expose-headers"
    ].lower()
