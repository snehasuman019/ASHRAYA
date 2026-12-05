"""create user sessions and refresh token generations

Revision ID: 0be91a5dc314
Revises: 77cfa3858085
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "0be91a5dc314"
down_revision: Union[str, Sequence[str], None] = "77cfa3858085"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "last_activity_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revocation_reason", sa.String(length=32), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id",
            "expires_at",
            name="uq_user_sessions_id_expires_at",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            ondelete="CASCADE",
            name="fk_user_sessions_user_id_users",
        ),
        sa.CheckConstraint(
            "expires_at > created_at",
            name="ck_user_sessions_expires_after_creation",
        ),
        sa.CheckConstraint(
            "(revoked_at IS NULL AND revocation_reason IS NULL) OR "
            "(revoked_at IS NOT NULL AND revocation_reason IS NOT NULL)",
            name="ck_user_sessions_revocation_fields_together",
        ),
        sa.CheckConstraint(
            "revocation_reason IS NULL OR revocation_reason IN "
            "('logout', 'logout_all', 'refresh_reuse', 'inactive_user')",
            name="ck_user_sessions_revocation_reason",
        ),
    )
    op.create_index(
        "ix_user_sessions_user_id",
        "user_sessions",
        ["user_id"],
    )
    op.create_index(
        "ix_user_sessions_expires_at",
        "user_sessions",
        ["expires_at"],
    )

    op.create_table(
        "refresh_tokens",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "session_expires_at",
            sa.DateTime(timezone=True),
            nullable=False,
        ),
        sa.Column("token_hash", postgresql.BYTEA(), nullable=False),
        sa.Column("generation", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "replaced_by_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash", name="uq_refresh_tokens_token_hash"),
        sa.UniqueConstraint(
            "session_id",
            "generation",
            name="uq_refresh_tokens_session_generation",
        ),
        sa.ForeignKeyConstraint(
            ["session_id", "session_expires_at"],
            ["user_sessions.id", "user_sessions.expires_at"],
            ondelete="CASCADE",
            name="fk_refresh_tokens_session_expiry",
        ),
        sa.ForeignKeyConstraint(
            ["replaced_by_id"],
            ["refresh_tokens.id"],
            ondelete="RESTRICT",
            name="fk_refresh_tokens_replaced_by",
        ),
        sa.CheckConstraint(
            "octet_length(token_hash) = 32",
            name="ck_refresh_tokens_sha256_hash_length",
        ),
        sa.CheckConstraint(
            "generation >= 1",
            name="ck_refresh_tokens_generation_positive",
        ),
        sa.CheckConstraint(
            "expires_at > created_at",
            name="ck_refresh_tokens_expires_after_creation",
        ),
        sa.CheckConstraint(
            "expires_at <= session_expires_at",
            name="ck_refresh_tokens_expires_within_session",
        ),
    )
    op.create_index(
        "uq_refresh_tokens_one_unconsumed_per_session",
        "refresh_tokens",
        ["session_id"],
        unique=True,
        postgresql_where=sa.text("consumed_at IS NULL"),
    )
    op.create_index(
        "ix_refresh_tokens_replaced_by_id",
        "refresh_tokens",
        ["replaced_by_id"],
    )


def downgrade() -> None:
    op.drop_table("refresh_tokens")
    op.drop_index("ix_user_sessions_expires_at", table_name="user_sessions")
    op.drop_index("ix_user_sessions_user_id", table_name="user_sessions")
    op.drop_table("user_sessions")
