import uuid
from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

if TYPE_CHECKING:
    from app.models.user import User


OCCUPATION_CATEGORIES = ("student", "working_professional", "other")
ACCOMMODATION_TYPES = (
    "shared_flat",
    "private_room",
    "pg_hostel",
    "entire_place",
    "flexible",
)
SMOKING_PREFERENCES = ("non_smoker", "occasional", "smoker_ok", "no_preference")
DRINKING_PREFERENCES = (
    "non_drinker",
    "social_drinker",
    "drinker_ok",
    "no_preference",
)
SLEEP_SCHEDULES = ("early_bird", "night_owl", "flexible")
CLEANLINESS_PREFERENCES = ("very_tidy", "moderate", "relaxed")
FOOD_PREFERENCES = (
    "vegetarian",
    "eggetarian",
    "non_vegetarian",
    "vegan",
    "no_preference",
)
WORK_STUDY_ROUTINES = (
    "wfh",
    "hybrid",
    "office_campus",
    "shift_based",
    "flexible",
)
GUESTS_PREFERENCES = (
    "no_guests",
    "occasional_guests",
    "frequent_guests",
    "flexible",
)
PETS_PREFERENCES = ("no_pets", "pet_friendly", "has_pets")
ROOMMATE_ARRANGEMENTS = (
    "single_roommate",
    "two_to_three",
    "group_ok",
    "flexible",
)
NOISE_TOLERANCES = ("quiet", "moderate", "lively")


def _enum_check(column_name: str, values: tuple[str, ...], nullable: bool = True) -> str:
    quoted = ", ".join(f"'{value}'" for value in values)
    if nullable:
        return f"{column_name} IS NULL OR {column_name} IN ({quoted})"
    return f"{column_name} IN ({quoted})"


class UserProfile(Base):
    """One-to-one roommate and shared-living profile owned by a user."""

    __tablename__ = "user_profiles"
    __table_args__ = (
        UniqueConstraint("user_id", name="uq_user_profiles_user_id"),
        CheckConstraint(
            "char_length(btrim(display_name)) >= 2",
            name="ck_user_profiles_display_name_nonempty",
        ),
        CheckConstraint(
            "char_length(btrim(preferred_city)) >= 2",
            name="ck_user_profiles_preferred_city_nonempty",
        ),
        CheckConstraint(
            "age IS NULL OR (age >= 18 AND age <= 100)",
            name="ck_user_profiles_age_range",
        ),
        CheckConstraint(
            "budget_min_paise IS NULL OR budget_min_paise >= 0",
            name="ck_user_profiles_budget_min_nonnegative",
        ),
        CheckConstraint(
            "budget_max_paise IS NULL OR budget_max_paise >= 0",
            name="ck_user_profiles_budget_max_nonnegative",
        ),
        CheckConstraint(
            "budget_min_paise IS NULL OR budget_max_paise IS NULL OR "
            "budget_min_paise <= budget_max_paise",
            name="ck_user_profiles_budget_min_lte_max",
        ),
        CheckConstraint(
            "preferred_localities IS NULL OR cardinality(preferred_localities) <= 10",
            name="ck_user_profiles_preferred_localities_max_items",
        ),
        CheckConstraint(
            _enum_check("occupation_category", OCCUPATION_CATEGORIES, nullable=False),
            name="ck_user_profiles_occupation_category",
        ),
        CheckConstraint(
            _enum_check("accommodation_type", ACCOMMODATION_TYPES),
            name="ck_user_profiles_accommodation_type",
        ),
        CheckConstraint(
            _enum_check("smoking_preference", SMOKING_PREFERENCES),
            name="ck_user_profiles_smoking_preference",
        ),
        CheckConstraint(
            _enum_check("drinking_preference", DRINKING_PREFERENCES),
            name="ck_user_profiles_drinking_preference",
        ),
        CheckConstraint(
            _enum_check("sleep_schedule", SLEEP_SCHEDULES),
            name="ck_user_profiles_sleep_schedule",
        ),
        CheckConstraint(
            _enum_check("cleanliness_preference", CLEANLINESS_PREFERENCES),
            name="ck_user_profiles_cleanliness_preference",
        ),
        CheckConstraint(
            _enum_check("food_preference", FOOD_PREFERENCES),
            name="ck_user_profiles_food_preference",
        ),
        CheckConstraint(
            _enum_check("work_study_routine", WORK_STUDY_ROUTINES),
            name="ck_user_profiles_work_study_routine",
        ),
        CheckConstraint(
            _enum_check("guests_preference", GUESTS_PREFERENCES),
            name="ck_user_profiles_guests_preference",
        ),
        CheckConstraint(
            _enum_check("pets_preference", PETS_PREFERENCES),
            name="ck_user_profiles_pets_preference",
        ),
        CheckConstraint(
            _enum_check("roommate_arrangement", ROOMMATE_ARRANGEMENTS),
            name="ck_user_profiles_roommate_arrangement",
        ),
        CheckConstraint(
            _enum_check("noise_tolerance", NOISE_TOLERANCES),
            name="ck_user_profiles_noise_tolerance",
        ),
        Index("ix_user_profiles_preferred_city", "preferred_city"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
            name="fk_user_profiles_user_id_users",
        ),
        nullable=False,
    )

    # Basic profile information
    display_name: Mapped[str] = mapped_column(String(80), nullable=False)
    bio: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    profile_photo_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    age: Mapped[int | None] = mapped_column(Integer, nullable=True)
    occupation_category: Mapped[str] = mapped_column(String(32), nullable=False)
    organization_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    role_or_course: Mapped[str | None] = mapped_column(String(160), nullable=True)

    # Location and accommodation
    preferred_city: Mapped[str] = mapped_column(String(100), nullable=False)
    preferred_localities: Mapped[list[str] | None] = mapped_column(
        ARRAY(String(100)),
        nullable=True,
    )
    budget_min_paise: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    budget_max_paise: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    preferred_move_in_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    accommodation_type: Mapped[str | None] = mapped_column(String(32), nullable=True)

    # Lifestyle preferences
    smoking_preference: Mapped[str | None] = mapped_column(String(32), nullable=True)
    drinking_preference: Mapped[str | None] = mapped_column(String(32), nullable=True)
    sleep_schedule: Mapped[str | None] = mapped_column(String(32), nullable=True)
    cleanliness_preference: Mapped[str | None] = mapped_column(String(32), nullable=True)
    food_preference: Mapped[str | None] = mapped_column(String(32), nullable=True)
    work_study_routine: Mapped[str | None] = mapped_column(String(32), nullable=True)
    guests_preference: Mapped[str | None] = mapped_column(String(32), nullable=True)
    pets_preference: Mapped[str | None] = mapped_column(String(32), nullable=True)

    # Roommate expectations
    roommate_arrangement: Mapped[str | None] = mapped_column(String(32), nullable=True)
    shared_space_expectations: Mapped[str | None] = mapped_column(
        String(500),
        nullable=True,
    )
    noise_tolerance: Mapped[str | None] = mapped_column(String(32), nullable=True)
    additional_preferences: Mapped[str | None] = mapped_column(
        String(1000),
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user: Mapped["User"] = relationship(back_populates="profile")
