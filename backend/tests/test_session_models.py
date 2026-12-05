import pytest
from sqlalchemy import CheckConstraint, ForeignKeyConstraint, UniqueConstraint


@pytest.mark.parametrize(
    ("session_days", "refresh_days"),
    [(0, 1), (31, 1), (30, 0), (30, 31), (7, 8)],
)
def test_session_lifetime_configuration_rejects_invalid_values(
    test_engine,
    session_days,
    refresh_days,
):
    from app.config import validate_session_lifetime_configuration

    with pytest.raises(RuntimeError):
        validate_session_lifetime_configuration(session_days, refresh_days)


def test_session_lifetime_configuration_defaults_to_thirty_days(test_engine):
    from app.config import (
        REFRESH_TOKEN_LIFETIME_DAYS,
        SESSION_ABSOLUTE_LIFETIME_DAYS,
        validate_session_lifetime_configuration,
    )

    assert SESSION_ABSOLUTE_LIFETIME_DAYS == 30
    assert REFRESH_TOKEN_LIFETIME_DAYS == 30
    validate_session_lifetime_configuration(
        SESSION_ABSOLUTE_LIFETIME_DAYS,
        REFRESH_TOKEN_LIFETIME_DAYS,
    )


def test_session_models_register_expected_postgresql_metadata(test_engine):
    import app.models
    from app.database import Base

    assert "user_sessions" in Base.metadata.tables
    assert "refresh_tokens" in Base.metadata.tables

    sessions = Base.metadata.tables["user_sessions"]
    tokens = Base.metadata.tables["refresh_tokens"]

    assert set(sessions.columns.keys()) >= {
        "id",
        "user_id",
        "created_at",
        "last_activity_at",
        "expires_at",
        "revoked_at",
        "revocation_reason",
    }
    assert sessions.c.id.primary_key
    assert sessions.c.id.type.as_uuid
    assert sessions.c.created_at.type.timezone
    assert sessions.c.last_activity_at.type.timezone
    assert sessions.c.expires_at.type.timezone
    assert any(
        foreign_key.target_fullname == "users.id"
        and foreign_key.ondelete == "CASCADE"
        for foreign_key in sessions.c.user_id.foreign_keys
    )
    assert any(
        isinstance(constraint, UniqueConstraint)
        and tuple(column.name for column in constraint.columns) == ("id", "expires_at")
        for constraint in sessions.constraints
    )
    assert any(
        isinstance(constraint, CheckConstraint)
        and constraint.name == "ck_user_sessions_expires_after_creation"
        for constraint in sessions.constraints
    )

    assert set(tokens.columns.keys()) >= {
        "id",
        "session_id",
        "session_expires_at",
        "token_hash",
        "generation",
        "created_at",
        "expires_at",
        "consumed_at",
        "replaced_by_id",
    }
    assert tokens.c.id.primary_key
    assert tokens.c.id.type.as_uuid
    assert tokens.c.token_hash.type.__class__.__name__ == "LargeBinary"
    assert tokens.c.created_at.type.timezone
    assert tokens.c.session_expires_at.type.timezone
    assert tokens.c.expires_at.type.timezone
    assert any(
        isinstance(constraint, ForeignKeyConstraint)
        and tuple(element.target_fullname for element in constraint.elements)
        == ("user_sessions.id", "user_sessions.expires_at")
        and constraint.ondelete == "CASCADE"
        for constraint in tokens.constraints
    )
    assert any(
        foreign_key.target_fullname == "refresh_tokens.id"
        and foreign_key.ondelete == "RESTRICT"
        for foreign_key in tokens.c.replaced_by_id.foreign_keys
    )
    assert any(
        isinstance(constraint, CheckConstraint)
        and constraint.name == "ck_refresh_tokens_sha256_hash_length"
        for constraint in tokens.constraints
    )
    assert any(
        isinstance(constraint, CheckConstraint)
        and constraint.name == "ck_refresh_tokens_expires_within_session"
        for constraint in tokens.constraints
    )
    assert any(
        isinstance(constraint, UniqueConstraint)
        and tuple(column.name for column in constraint.columns) == ("token_hash",)
        and constraint.name == "uq_refresh_tokens_token_hash"
        for constraint in tokens.constraints
    )
    assert any(
        isinstance(constraint, UniqueConstraint)
        and tuple(column.name for column in constraint.columns)
        == ("session_id", "generation")
        for constraint in tokens.constraints
    )
    assert tokens.indexes
    active_token_index = next(
        index
        for index in tokens.indexes
        if index.name == "uq_refresh_tokens_one_unconsumed_per_session"
    )
    assert active_token_index.unique
    assert str(active_token_index.dialect_options["postgresql"]["where"]) == (
        "consumed_at IS NULL"
    )
    assert not any(
        isinstance(constraint, CheckConstraint)
        and "replaced_by_id" in str(constraint.sqltext)
        for constraint in tokens.constraints
    )
    assert {column.name for column in tokens.columns} == {
        "id",
        "session_id",
        "session_expires_at",
        "token_hash",
        "generation",
        "created_at",
        "expires_at",
        "consumed_at",
        "replaced_by_id",
    }
