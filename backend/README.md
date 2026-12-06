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

## User Profiles

The `user_profiles` table (`app.models.user_profile.UserProfile`) stores a one-to-one roommate and shared-living profile keyed to `users.id` (`ON DELETE CASCADE`, `uq_user_profiles_user_id`), with UUID primary keys, UTC timestamps (`created_at`, `updated_at`), integer paise budgets (`budget_min_paise`, `budget_max_paise` as `BIGINT`), PostgreSQL `CHECK` constraints, and an index on `preferred_city`.

### Profile endpoints

All profile endpoints use the `/api/v1/profiles` prefix and require a valid `Authorization: Bearer <access_token>` header backed by an active, non-revoked session (`get_current_user`). Ownership is derived exclusively from the authenticated user; unknown or ownership fields (such as `user_id`, `id`, or `email`) are rejected (`422`).

- `GET /api/v1/profiles/me`: Retrieve the authenticated user's profile (`200`), or `404` if no profile exists yet.
- `PUT /api/v1/profiles/me`: Create (`201`) or fully replace (`200`) the authenticated user's profile. Required fields: `display_name`, `occupation_category` (`student`, `working_professional`, `other`), and `preferred_city`.
- `PATCH /api/v1/profiles/me`: Partially update only the supplied fields (`200`), validating merged budget bounds (`budget_min_paise <= budget_max_paise`). Returns `404` if no profile exists yet.

### Example `PUT /api/v1/profiles/me` request

```json
{
  "display_name": "Aarav Mehta",
  "bio": "Software engineer moving to Bengaluru, looking for a calm flatshare.",
  "profile_photo_url": "https://cdn.example.com/avatars/aarav.jpg",
  "age": 25,
  "occupation_category": "working_professional",
  "organization_name": "Acme Systems",
  "role_or_course": "Backend Engineer",
  "preferred_city": "Bengaluru",
  "preferred_localities": ["Indiranagar", "Koramangala"],
  "budget_min_paise": 1500000,
  "budget_max_paise": 2200000,
  "preferred_move_in_date": "2027-01-15",
  "accommodation_type": "shared_flat",
  "smoking_preference": "non_smoker",
  "drinking_preference": "social_drinker",
  "sleep_schedule": "early_bird",
  "cleanliness_preference": "very_tidy",
  "food_preference": "vegetarian",
  "work_study_routine": "hybrid",
  "guests_preference": "occasional_guests",
  "pets_preference": "pet_friendly",
  "roommate_arrangement": "single_roommate",
  "shared_space_expectations": "Keep kitchen clean and split utility bills equally.",
  "noise_tolerance": "quiet",
  "additional_preferences": "Prefer natural light and nearby metro access."
}
```

### Example `200`/`201` response

```json
{
  "id": "8c8d7b1e-3a41-4a92-9b1f-9a21b4f3e012",
  "display_name": "Aarav Mehta",
  "bio": "Software engineer moving to Bengaluru, looking for a calm flatshare.",
  "profile_photo_url": "https://cdn.example.com/avatars/aarav.jpg",
  "age": 25,
  "occupation_category": "working_professional",
  "organization_name": "Acme Systems",
  "role_or_course": "Backend Engineer",
  "preferred_city": "Bengaluru",
  "preferred_localities": ["Indiranagar", "Koramangala"],
  "budget_min_paise": 1500000,
  "budget_max_paise": 2200000,
  "preferred_move_in_date": "2027-01-15",
  "accommodation_type": "shared_flat",
  "smoking_preference": "non_smoker",
  "drinking_preference": "social_drinker",
  "sleep_schedule": "early_bird",
  "cleanliness_preference": "very_tidy",
  "food_preference": "vegetarian",
  "work_study_routine": "hybrid",
  "guests_preference": "occasional_guests",
  "pets_preference": "pet_friendly",
  "roommate_arrangement": "single_roommate",
  "shared_space_expectations": "Keep kitchen clean and split utility bills equally.",
  "noise_tolerance": "quiet",
  "additional_preferences": "Prefer natural light and nearby metro access.",
  "created_at": "2027-01-01T10:00:00Z",
  "updated_at": "2027-01-01T10:00:00Z"
}
```

### Privacy and validation behavior

- Profiles are private to the owning authenticated user by default (no public cross-user profile lookup route is exposed in Stage 5A/5C).
- Responses never return `user_id`, email addresses, phone numbers, password hashes, session identifiers, or refresh tokens.
- Exact home addresses and date of birth are not collected.
- `profile_photo_url` accepts `https://` URLs up to 512 characters without embedded credentials, invalid/out-of-range ports, local-only hostnames (`localhost`, `*.local`, `*.internal`, `*.localdomain`), or non-public IP literals (loopback, private, link-local, reserved, multicast, unspecified, or IPv4-mapped non-public addresses). This is input syntax/address-literal validation only—no DNS lookups or server-side URL fetching are performed, and the backend never fetches `profile_photo_url`.
- `preferred_localities` is stored as PostgreSQL `VARCHAR(100)[]` and constrained at both API and database levels (`ck_user_profiles_preferred_localities_max_items`) to at most 10 entries when non-null.
- Monetary budgets are stored and validated strictly as integer paise (`0` to `1000000000`).
- Concurrent initial `PUT /api/v1/profiles/me` requests for the same user handle the unique `user_id` race (`uq_user_profiles_user_id`) by rolling back safely, reloading the committed profile row, and applying the second request's full `PUT` replacement (`200`).

### Migrations and profile tests

Apply pending migrations to your configured database (with `APP_ENV` and database environment variables set):

```powershell
Set-Location backend
.\.venv\Scripts\python.exe -m alembic upgrade head
```

Run the profile tests or the full backend suite against the isolated Testcontainers PostgreSQL database:

```powershell
Set-Location backend
.\.venv\Scripts\python.exe -m pytest tests/test_profiles.py
.\.venv\Scripts\python.exe -m pytest
```
