import secrets
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import CheckConstraint, UniqueConstraint, create_engine, inspect, select, text
from sqlalchemy.engine import URL
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session


def _register_and_login(client, email: str, password: str = "Correct-Horse-42!") -> str:
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password},
    )
    assert reg.status_code == 201
    login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert login.status_code == 200
    return login.json()["access_token"]


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _full_profile_payload(**overrides) -> dict:
    payload = {
        "display_name": "  Aarav Mehta  ",
        "bio": "Software engineer moving to Bengaluru, looking for a calm flatshare.",
        "profile_photo_url": "https://cdn.example.com/avatars/aarav.jpg",
        "age": 25,
        "occupation_category": "working_professional",
        "organization_name": "Acme Systems",
        "role_or_course": "Backend Engineer",
        "preferred_city": "  Bengaluru  ",
        "preferred_localities": ["Indiranagar", "Koramangala", "indiranagar"],
        "budget_min_paise": 1_500_000,
        "budget_max_paise": 2_200_000,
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
    }
    payload.update(overrides)
    return payload


def test_user_profile_model_registers_expected_metadata(test_engine):
    import app.models
    from app.database import Base

    assert "user_profiles" in Base.metadata.tables
    profiles = Base.metadata.tables["user_profiles"]

    assert profiles.c.id.primary_key
    assert profiles.c.id.type.as_uuid
    assert profiles.c.created_at.type.timezone
    assert profiles.c.updated_at.type.timezone
    assert profiles.c.budget_min_paise.type.__class__.__name__ == "BigInteger"
    assert profiles.c.budget_max_paise.type.__class__.__name__ == "BigInteger"
    assert any(
        foreign_key.target_fullname == "users.id" and foreign_key.ondelete == "CASCADE"
        for foreign_key in profiles.c.user_id.foreign_keys
    )
    assert any(
        isinstance(constraint, UniqueConstraint)
        and tuple(column.name for column in constraint.columns) == ("user_id",)
        for constraint in profiles.constraints
    )
    assert any(
        isinstance(constraint, CheckConstraint)
        and constraint.name == "ck_user_profiles_budget_min_lte_max"
        for constraint in profiles.constraints
    )
    assert any(
        isinstance(constraint, CheckConstraint)
        and constraint.name == "ck_user_profiles_preferred_localities_max_items"
        for constraint in profiles.constraints
    )
    assert any(
        index.name == "ix_user_profiles_preferred_city"
        for index in profiles.indexes
    )


def test_profile_endpoints_reject_unauthenticated_and_invalid_tokens(api_client):
    for method, url in (
        ("GET", "/api/v1/profiles/me"),
        ("PUT", "/api/v1/profiles/me"),
        ("PATCH", "/api/v1/profiles/me"),
    ):
        missing = api_client.request(method, url)
        assert missing.status_code == 401

        invalid = api_client.request(
            method,
            url,
            headers={"Authorization": "Bearer not-a-valid-jwt"},
        )
        assert invalid.status_code == 401


def test_missing_profile_returns_not_found_for_get_and_patch(api_client):
    token = _register_and_login(api_client, "missing-profile@example.com")

    get_resp = api_client.get("/api/v1/profiles/me", headers=_auth_headers(token))
    assert get_resp.status_code == 404
    assert get_resp.json() == {"detail": "Profile not found."}

    patch_resp = api_client.patch(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json={"display_name": "Still Missing"},
    )
    assert patch_resp.status_code == 404
    assert patch_resp.json() == {"detail": "Profile not found."}


def test_create_retrieve_replace_and_persist_profile(api_client):
    token = _register_and_login(api_client, "creator@example.com")

    create_resp = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(),
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["display_name"] == "Aarav Mehta"
    assert created["preferred_city"] == "Bengaluru"
    assert created["preferred_localities"] == ["Indiranagar", "Koramangala"]
    assert created["budget_min_paise"] == 1_500_000
    assert created["budget_max_paise"] == 2_200_000
    assert created["preferred_move_in_date"] == "2027-01-15"
    assert created["occupation_category"] == "working_professional"
    assert "id" in created
    assert "created_at" in created
    assert "updated_at" in created

    for forbidden_key in (
        "user_id",
        "email",
        "hashed_password",
        "is_active",
        "is_verified",
        "session_id",
        "refresh_token",
    ):
        assert forbidden_key not in created

    get_resp = api_client.get("/api/v1/profiles/me", headers=_auth_headers(token))
    assert get_resp.status_code == 200
    assert get_resp.json()["id"] == created["id"]
    assert get_resp.json()["bio"] == created["bio"]

    # Full PUT replaces optional omitted fields with None while preserving profile row ID.
    replace_resp = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json={
            "display_name": "Aarav M.",
            "occupation_category": "student",
            "preferred_city": "Pune",
            "bio": "   ",
            "preferred_localities": [],
        },
    )
    assert replace_resp.status_code == 200
    replaced = replace_resp.json()
    assert replaced["id"] == created["id"]
    assert replaced["display_name"] == "Aarav M."
    assert replaced["occupation_category"] == "student"
    assert replaced["preferred_city"] == "Pune"
    assert replaced["bio"] is None
    assert replaced["preferred_localities"] is None
    assert replaced["budget_min_paise"] is None
    assert replaced["smoking_preference"] is None


def test_partial_patch_updates_only_supplied_fields(api_client):
    token = _register_and_login(api_client, "patcher@example.com")
    create_resp = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(),
    )
    assert create_resp.status_code == 201

    patch_resp = api_client.patch(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json={
            "preferred_city": "Mumbai",
            "budget_max_paise": 2_500_000,
            "bio": None,
        },
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert patched["preferred_city"] == "Mumbai"
    assert patched["budget_min_paise"] == 1_500_000
    assert patched["budget_max_paise"] == 2_500_000
    assert patched["bio"] is None
    assert patched["display_name"] == "Aarav Mehta"
    assert patched["smoking_preference"] == "non_smoker"

    # Required fields cannot be cleared to null via PATCH.
    null_required = api_client.patch(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json={"display_name": None},
    )
    assert null_required.status_code == 422


def test_budget_range_and_type_validation(api_client):
    token = _register_and_login(api_client, "budgets@example.com")

    invalid_put = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(
            budget_min_paise=2_000_000,
            budget_max_paise=1_000_000,
        ),
    )
    assert invalid_put.status_code == 422

    for bad_budget in (-1, 15000.0, 15000.5, True, 2_000_000_000):
        bad_resp = api_client.put(
            "/api/v1/profiles/me",
            headers=_auth_headers(token),
            json=_full_profile_payload(
                budget_min_paise=bad_budget,
                budget_max_paise=None,
            ),
        )
        assert bad_resp.status_code == 422

    created = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(
            budget_min_paise=1_500_000,
            budget_max_paise=2_000_000,
        ),
    )
    assert created.status_code == 201

    # Merged PATCH budget validation must catch budget_max_paise < existing budget_min_paise.
    merged_bad_max = api_client.patch(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json={"budget_max_paise": 1_200_000},
    )
    assert merged_bad_max.status_code == 422

    merged_bad_min = api_client.patch(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json={"budget_min_paise": 2_500_000},
    )
    assert merged_bad_min.status_code == 422

    still_intact = api_client.get("/api/v1/profiles/me", headers=_auth_headers(token))
    assert still_intact.status_code == 200
    assert still_intact.json()["budget_min_paise"] == 1_500_000
    assert still_intact.json()["budget_max_paise"] == 2_000_000


@pytest.mark.parametrize(
    "overrides",
    [
        {"display_name": "A"},
        {"display_name": "Bad\nName"},
        {"preferred_city": "X"},
        {"occupation_category": "landlord"},
        {"accommodation_type": "castle"},
        {"smoking_preference": "chain_smoker"},
        {"sleep_schedule": "random"},
        {"age": 17},
        {"age": 101},
        {"age": True},
        {"profile_photo_url": "http://cdn.example.com/photo.jpg"},
        {"profile_photo_url": "javascript:alert(1)"},
        {"profile_photo_url": "https://user:pass@cdn.example.com/photo.jpg"},
        {"profile_photo_url": "https://localhost/photo.jpg"},
        {"preferred_localities": [f"Area {idx}" for idx in range(11)]},
        {"preferred_move_in_date": "2027-01-15T10:00:00"},
        {"preferred_move_in_date": "1999-12-31"},
        {"user_id": "11111111-1111-4111-8111-111111111111"},
        {"email": "spoof@example.com"},
    ],
)
def test_invalid_or_forbidden_profile_fields_are_rejected(api_client, overrides):
    token = _register_and_login(api_client, "validation@example.com")

    response = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(**overrides),
    )
    assert response.status_code == 422


def test_profile_ownership_isolation_between_users(api_client):
    token_a = _register_and_login(api_client, "owner-a@example.com")
    token_b = _register_and_login(api_client, "owner-b@example.com")

    resp_a = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token_a),
        json=_full_profile_payload(display_name="Owner A", preferred_city="Bengaluru"),
    )
    assert resp_a.status_code == 201
    profile_a_id = resp_a.json()["id"]

    # User B does not see User A's profile.
    assert (
        api_client.get("/api/v1/profiles/me", headers=_auth_headers(token_b)).status_code
        == 404
    )

    resp_b = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token_b),
        json=_full_profile_payload(display_name="Owner B", preferred_city="Hyderabad"),
    )
    assert resp_b.status_code == 201
    assert resp_b.json()["id"] != profile_a_id

    # Updating User B leaves User A's profile untouched.
    patch_b = api_client.patch(
        "/api/v1/profiles/me",
        headers=_auth_headers(token_b),
        json={"display_name": "Owner B Updated"},
    )
    assert patch_b.status_code == 200

    check_a = api_client.get("/api/v1/profiles/me", headers=_auth_headers(token_a))
    assert check_a.status_code == 200
    assert check_a.json()["display_name"] == "Owner A"
    assert check_a.json()["preferred_city"] == "Bengaluru"


def test_revoked_session_token_cannot_access_profile_endpoints(api_client):
    token = _register_and_login(api_client, "revoked-profile@example.com")
    created = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(),
    )
    assert created.status_code == 201

    logout = api_client.post("/api/v1/auth/logout", headers=_auth_headers(token))
    assert logout.status_code == 204

    after_logout = api_client.get(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
    )
    assert after_logout.status_code == 401


def test_cors_preflight_allows_put_and_patch_for_allowlisted_origin(api_client):
    for method in ("PUT", "PATCH"):
        preflight = api_client.options(
            "/api/v1/profiles/me",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": method,
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers["access-control-allow-origin"] == "http://localhost:5173"
        assert method in preflight.headers["access-control-allow-methods"]


def test_profile_migration_upgrade_and_downgrade_roundtrip(test_engine, monkeypatch):
    from alembic import command
    from alembic.config import Config
    from testcontainers.postgres import PostgresContainer

    from tests.conftest import (
        BACKEND_DIR,
        TEST_DATABASE_IMAGE,
        TEST_DATABASE_NAME,
        TEST_DATABASE_USER,
        _assert_loopback_target,
    )

    tables_on_test_engine = set(inspect(test_engine).get_table_names())
    assert {"users", "user_sessions", "refresh_tokens", "user_profiles"} <= tables_on_test_engine

    # Exercise full upgrade -> downgrade -> upgrade in a dedicated disposable container
    # so the shared session test_engine remains cleanly at head.
    import app.database as app_database

    disposable_password = secrets.token_urlsafe(24)
    container = PostgresContainer(
        TEST_DATABASE_IMAGE,
        username=TEST_DATABASE_USER,
        password=disposable_password,
        dbname=TEST_DATABASE_NAME,
        driver="psycopg",
    )
    container.start()
    disposable_engine = None
    try:
        mapped_port = int(container.get_exposed_port(5432))
        _assert_loopback_target("localhost", mapped_port, TEST_DATABASE_NAME)
        disposable_url = URL.create(
            drivername="postgresql+psycopg",
            username=TEST_DATABASE_USER,
            password=disposable_password,
            host="localhost",
            port=mapped_port,
            database=TEST_DATABASE_NAME,
        )
        disposable_engine = create_engine(disposable_url, pool_pre_ping=True)
        with disposable_engine.connect() as conn:
            assert conn.scalar(text("SELECT current_database()")) == TEST_DATABASE_NAME

        monkeypatch.setattr(app_database, "engine", disposable_engine)
        alembic_config = Config(str(BACKEND_DIR / "alembic.ini"))

        command.upgrade(alembic_config, "head")
        upgraded_tables = set(inspect(disposable_engine).get_table_names())
        assert {
            "users",
            "user_sessions",
            "refresh_tokens",
            "user_profiles",
        } <= upgraded_tables

        command.downgrade(alembic_config, "0be91a5dc314")
        downgraded_tables = set(inspect(disposable_engine).get_table_names())
        assert "user_profiles" not in downgraded_tables
        assert {"users", "user_sessions", "refresh_tokens"} <= downgraded_tables

        command.upgrade(alembic_config, "head")
        reupgraded_tables = set(inspect(disposable_engine).get_table_names())
        assert "user_profiles" in reupgraded_tables
    finally:
        if disposable_engine is not None:
            disposable_engine.dispose()
        container.stop()


@pytest.mark.parametrize(
    "photo_url",
    [
        "https://cdn.example.com/avatars/aarav.jpg",
        "https://images.example.co.in:8443/u/1.webp?w=256",
        "https://s3.ap-south-1.amazonaws.com/bucket/avatar.png",
    ],
)
def test_valid_public_https_photo_urls_are_accepted(api_client, photo_url):
    token = _register_and_login(
        api_client,
        f"valid-url-{secrets.token_hex(4)}@example.com",
    )
    response = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(profile_photo_url=photo_url),
    )
    assert response.status_code == 201
    assert response.json()["profile_photo_url"] == photo_url


@pytest.mark.parametrize(
    "bad_photo_url",
    [
        "http://cdn.example.com/photo.jpg",
        "javascript:alert(1)",
        "data:image/png;base64,AAAA",
        "https://user@cdn.example.com/photo.jpg",
        "https://user:pass@cdn.example.com/photo.jpg",
        "https://cdn.example.com/my photo.jpg",
        "https://cdn.example.com/photo\n.jpg",
        "https://cdn.example.com:abc/photo.jpg",
        "https://cdn.example.com:0/photo.jpg",
        "https://cdn.example.com:65536/photo.jpg",
        "https://cdn.example.com:/photo.jpg",
        "https://[invalid/photo.jpg",
        "https://cdn..example.com/photo.jpg",
        "https://999.1.1.1/photo.jpg",
        "https://cdn.example.com%20/photo.jpg",
        "https://localhost/photo.jpg",
        "https://avatar.localhost/photo.jpg",
        "https://nas.local/photo.jpg",
        "https://storage.internal/photo.jpg",
        "https://host.localdomain/photo.jpg",
        "https://127.0.0.1/photo.jpg",
        "https://10.0.0.1/photo.jpg",
        "https://172.16.0.1/photo.jpg",
        "https://192.168.1.10/photo.jpg",
        "https://169.254.169.254/latest/meta-data",
        "https://0.0.0.0/photo.jpg",
        "https://224.0.0.1/photo.jpg",
        "https://240.0.0.1/photo.jpg",
        "https://[::1]/photo.jpg",
        "https://[::]/photo.jpg",
        "https://[fe80::1]/photo.jpg",
        "https://[fc00::1]/photo.jpg",
        "https://[::ffff:127.0.0.1]/photo.jpg",
        "https://[::ffff:192.168.1.1]/photo.jpg",
    ],
)
def test_unsafe_and_malformed_photo_urls_are_rejected(api_client, bad_photo_url):
    token = _register_and_login(
        api_client,
        f"bad-url-{secrets.token_hex(4)}@example.com",
    )
    response = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(profile_photo_url=bad_photo_url),
    )
    assert response.status_code == 422


def test_patch_empty_clearing_and_required_null_semantics(api_client):
    token = _register_and_login(api_client, "patch-edges@example.com")
    created = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(
            budget_min_paise=1_000_000,
            budget_max_paise=2_000_000,
        ),
    )
    assert created.status_code == 201
    initial_body = created.json()

    # Empty PATCH is a safe no-op leaving existing fields intact.
    empty_patch = api_client.patch(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json={},
    )
    assert empty_patch.status_code == 200
    assert empty_patch.json()["display_name"] == initial_body["display_name"]
    assert empty_patch.json()["budget_min_paise"] == 1_000_000
    assert empty_patch.json()["budget_max_paise"] == 2_000_000

    # Clearing budget_min_paise and budget_max_paise via null succeeds cleanly.
    clear_min = api_client.patch(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json={"budget_min_paise": None},
    )
    assert clear_min.status_code == 200
    assert clear_min.json()["budget_min_paise"] is None
    assert clear_min.json()["budget_max_paise"] == 2_000_000

    clear_max = api_client.patch(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json={"budget_max_paise": None},
    )
    assert clear_max.status_code == 200
    assert clear_max.json()["budget_max_paise"] is None

    # Required non-nullable fields reject explicit null on PATCH.
    for required_field in ("display_name", "preferred_city", "occupation_category"):
        rejected = api_client.patch(
            "/api/v1/profiles/me",
            headers=_auth_headers(token),
            json={required_field: None},
        )
        assert rejected.status_code == 422


def test_age_and_budget_boundaries_and_equal_range(api_client):
    token = _register_and_login(api_client, "boundaries@example.com")

    lower = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(
            age=18,
            budget_min_paise=0,
            budget_max_paise=0,
        ),
    )
    assert lower.status_code == 201
    assert lower.json()["age"] == 18
    assert lower.json()["budget_min_paise"] == 0
    assert lower.json()["budget_max_paise"] == 0

    upper = api_client.put(
        "/api/v1/profiles/me",
        headers=_auth_headers(token),
        json=_full_profile_payload(
            age=100,
            budget_min_paise=1_000_000_000,
            budget_max_paise=1_000_000_000,
        ),
    )
    assert upper.status_code == 200
    assert upper.json()["age"] == 100
    assert upper.json()["budget_min_paise"] == 1_000_000_000
    assert upper.json()["budget_max_paise"] == 1_000_000_000


def test_database_rejects_more_than_ten_localities_and_cascades_user_delete(
    test_engine,
):
    from app.core.security import hash_password
    from app.models.user import User
    from app.models.user_profile import UserProfile

    temp_email = f"db-constraints-{secrets.token_hex(6)}@example.com"
    with Session(bind=test_engine) as session:
        user = User(
            email=temp_email,
            hashed_password=hash_password("Correct-Horse-42!"),
        )
        session.add(user)
        session.commit()
        user_id = user.id

    try:
        # Direct database insert exceeding 10 localities must fail CheckConstraint.
        with Session(bind=test_engine) as session:
            too_many = UserProfile(
                user_id=user_id,
                display_name="Locality Tester",
                occupation_category="student",
                preferred_city="Pune",
                preferred_localities=[f"Area {i}" for i in range(11)],
            )
            session.add(too_many)
            with pytest.raises(IntegrityError):
                session.commit()
            session.rollback()

        # Null preferred_localities remains valid, and deleting User cascades.
        with Session(bind=test_engine) as session:
            valid_profile = UserProfile(
                user_id=user_id,
                display_name="Cascade Tester",
                occupation_category="student",
                preferred_city="Pune",
                preferred_localities=None,
            )
            session.add(valid_profile)
            session.commit()

        with Session(bind=test_engine) as session:
            db_user = session.get(User, user_id)
            assert db_user is not None
            session.delete(db_user)
            session.commit()

        with Session(bind=test_engine) as session:
            remaining = session.scalar(
                select(UserProfile).where(UserProfile.user_id == user_id)
            )
            assert remaining is None
    finally:
        with Session(bind=test_engine) as cleanup:
            leftover_user = cleanup.get(User, user_id)
            if leftover_user is not None:
                cleanup.delete(leftover_user)
                cleanup.commit()


def test_concurrent_initial_put_creates_single_profile_and_preserves_session(
    test_engine,
    monkeypatch,
):
    from app.core.security import hash_password
    from app.models.user import User
    from app.models.user_profile import UserProfile
    from app.schemas.profile import UserProfilePut
    import app.services.profile_service as profile_service

    temp_email = f"concurrent-put-{secrets.token_hex(6)}@example.com"
    with Session(bind=test_engine) as session:
        user = User(
            email=temp_email,
            hashed_password=hash_password("Correct-Horse-42!"),
        )
        session.add(user)
        session.commit()
        user_id = user.id

    original_lookup = profile_service.get_profile_by_user_id
    barrier = threading.Barrier(2, timeout=10)
    entered_lock = threading.Lock()
    initial_reads = 0

    def synchronized_lookup(db: Session, target_user_id: uuid.UUID):
        nonlocal initial_reads
        result = original_lookup(db, target_user_id)
        if result is None and target_user_id == user_id:
            with entered_lock:
                initial_reads += 1
                should_wait = initial_reads <= 2
            if should_wait:
                barrier.wait()
        return result

    monkeypatch.setattr(
        profile_service,
        "get_profile_by_user_id",
        synchronized_lookup,
    )

    payload_one = UserProfilePut(
        **_full_profile_payload(display_name="First Writer", preferred_city="Bengaluru")
    )
    payload_two = UserProfilePut(
        **_full_profile_payload(display_name="Second Writer", preferred_city="Chennai")
    )

    def run_upsert(payload: UserProfilePut) -> tuple[bool, str, uuid.UUID]:
        with Session(bind=test_engine) as session:
            profile, created = profile_service.upsert_profile(session, user_id, payload)
            # Confirm the session remains usable after any rollback/retry.
            reloaded = session.scalar(
                select(UserProfile).where(UserProfile.user_id == user_id)
            )
            assert reloaded is not None
            return created, profile.display_name, profile.id

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            future_one = pool.submit(run_upsert, payload_one)
            future_two = pool.submit(run_upsert, payload_two)
            result_one = future_one.result()
            result_two = future_two.result()

        created_flags = sorted([result_one[0], result_two[0]])
        assert created_flags == [False, True]
        assert result_one[2] == result_two[2]

        with Session(bind=test_engine) as session:
            rows = list(
                session.scalars(
                    select(UserProfile).where(UserProfile.user_id == user_id)
                ).all()
            )
            assert len(rows) == 1
            loser_name = result_two[1] if not result_two[0] else result_one[1]
            assert rows[0].display_name == loser_name
    finally:
        with Session(bind=test_engine) as cleanup:
            db_user = cleanup.get(User, user_id)
            if db_user is not None:
                cleanup.delete(db_user)
                cleanup.commit()


def test_upsert_does_not_swallow_unrelated_integrity_errors(test_engine):
    from app.schemas.profile import UserProfilePut
    from app.services.profile_service import upsert_profile

    missing_user_id = uuid.uuid4()
    payload = UserProfilePut(**_full_profile_payload())

    with Session(bind=test_engine) as session:
        with pytest.raises(IntegrityError):
            upsert_profile(session, missing_user_id, payload)
        # Session was rolled back cleanly and remains usable.
        assert session.scalar(text("SELECT 1")) == 1
