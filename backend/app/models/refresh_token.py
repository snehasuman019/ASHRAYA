import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class RefreshToken(Base):
    """A hashed, single-use generation belonging to one user session."""

    __tablename__ = "refresh_tokens"
    __table_args__ = (
        ForeignKeyConstraint(
            ["session_id", "session_expires_at"],
            ["user_sessions.id", "user_sessions.expires_at"],
            ondelete="CASCADE",
            name="fk_refresh_tokens_session_expiry",
        ),
        UniqueConstraint(
            "session_id",
            "generation",
            name="uq_refresh_tokens_session_generation",
        ),
        UniqueConstraint(
            "token_hash",
            name="uq_refresh_tokens_token_hash",
        ),
        CheckConstraint(
            "octet_length(token_hash) = 32",
            name="ck_refresh_tokens_sha256_hash_length",
        ),
        CheckConstraint(
            "generation >= 1",
            name="ck_refresh_tokens_generation_positive",
        ),
        CheckConstraint(
            "expires_at > created_at",
            name="ck_refresh_tokens_expires_after_creation",
        ),
        CheckConstraint(
            "expires_at <= session_expires_at",
            name="ck_refresh_tokens_expires_within_session",
        ),
        Index(
            "uq_refresh_tokens_one_unconsumed_per_session",
            "session_id",
            unique=True,
            postgresql_where=text("consumed_at IS NULL"),
        ),
        Index("ix_refresh_tokens_replaced_by_id", "replaced_by_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        nullable=False,
    )
    session_expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    token_hash: Mapped[bytes] = mapped_column(
        LargeBinary,
        nullable=False,
    )
    generation: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    consumed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    replaced_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "refresh_tokens.id",
            ondelete="RESTRICT",
            name="fk_refresh_tokens_replaced_by",
        ),
        nullable=True,
    )
