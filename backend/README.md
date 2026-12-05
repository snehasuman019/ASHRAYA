# ASHRAYA backend tests

## Requirements

- Python 3.13
- Docker Desktop running locally (or an available Docker daemon)

The tests start a disposable PostgreSQL 16 container through Testcontainers. It
uses a dynamically mapped loopback port and the `ashraya_test` database. The
tests verify the target before connecting, apply the existing Alembic migrations
to that container only, roll back each test's transaction, and remove the
container at the end of the test session. They do not use the development
database, the Hotel Booking database, or the root `.env` file.

## Install test dependencies

From the repository root, create/activate the backend virtual environment and
install the test requirements:

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/Activate.ps1
python -m pip install -r backend/requirements-test.txt
```

If the virtual environment already exists, activate it instead of recreating it.

## Run tests

```powershell
Set-Location backend
python -m pytest
```

The test setup disables python-dotenv before importing the application and
supplies temporary database and JWT settings. No production credentials or
`.env` values are needed.

## Browser authentication configuration

`APP_ENV` is required at startup and must be explicitly set to `development`,
`test`, or `production`. For local HTTP development, set `APP_ENV=development`,
`CORS_ALLOWED_ORIGINS=http://localhost:5173`, and
`REFRESH_COOKIE_SECURE=false`. Development mode defaults the origin to
`http://localhost:5173` and the refresh cookie to non-Secure; set the explicit
values above when configuring a local environment.

Production must set `APP_ENV=production`, provide `CORS_ALLOWED_ORIGINS` as a
comma-separated list of exact HTTPS frontend origins, and keep
`REFRESH_COOKIE_SECURE=true`. Production startup rejects missing origins,
localhost origins, and insecure refresh cookies. Origins must not contain
wildcards, credentials, paths, query strings, fragments, whitespace, or invalid
hostnames/ports. Credentialed CORS uses only the configured exact origins.

All production API traffic must use HTTPS. Terminate TLS at a trusted reverse
proxy or load balancer, restrict the backend so clients cannot bypass that
trusted ingress, and configure the proxy to overwrite or strip client-supplied
forwarded-protocol headers. The ASGI application does not trust
`X-Forwarded-Proto` from arbitrary clients. If the ASGI server is configured to
interpret forwarded headers, its trusted-proxy list must name only the actual
proxy addresses; never trust all sources. The ingress must reject cleartext API
requests; redirecting an already-sent authentication POST is not sufficient.
This repository does not contain the production ingress configuration, so
verifying TLS termination and cleartext rejection remains an operational
deployment check.

Refresh cookies are HttpOnly, host-only, and scoped to `/api/v1/auth`. Local
HTTP development uses `REFRESH_COOKIE_SECURE=false` and `SameSite=Lax`; production
uses Secure cookies. `REFRESH_COOKIE_SAMESITE=None` is accepted only with Secure
cookies. Keep production frontend and API deployments same-site when possible;
cross-site cookies require `SameSite=None; Secure` and may be restricted by
browsers.

Login and refresh requests must include an allowlisted `Origin`. Login returns
the short-lived access token in JSON and the refresh token only in the HttpOnly
cookie. A browser client obtains a CSRF proof from the `X-CSRF-Token` response
header on login or `GET /api/v1/auth/csrf`, then sends it in that header on
`POST /api/v1/auth/refresh`. The proof is HMAC-bound to the refresh cookie and
is not itself an authentication credential. Send browser requests with
credentials enabled. Logout endpoints require an access-token bearer header.
