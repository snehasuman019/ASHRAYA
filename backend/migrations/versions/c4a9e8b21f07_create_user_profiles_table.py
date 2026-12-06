"""create user profiles table

Revision ID: c4a9e8b21f07
Revises: 0be91a5dc314
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "c4a9e8b21f07"
down_revision: Union[str, Sequence[str], None] = "0be91a5dc314"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_profiles",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("display_name", sa.String(length=80), nullable=False),
        sa.Column("bio", sa.String(length=1000), nullable=True),
        sa.Column("profile_photo_url", sa.String(length=512), nullable=True),
        sa.Column("age", sa.Integer(), nullable=True),
        sa.Column("occupation_category", sa.String(length=32), nullable=False),
        sa.Column("organization_name", sa.String(length=160), nullable=True),
        sa.Column("role_or_course", sa.String(length=160), nullable=True),
        sa.Column("preferred_city", sa.String(length=100), nullable=False),
        sa.Column(
            "preferred_localities",
            postgresql.ARRAY(sa.String(length=100)),
            nullable=True,
        ),
        sa.Column("budget_min_paise", sa.BigInteger(), nullable=True),
        sa.Column("budget_max_paise", sa.BigInteger(), nullable=True),
        sa.Column("preferred_move_in_date", sa.Date(), nullable=True),
        sa.Column("accommodation_type", sa.String(length=32), nullable=True),
        sa.Column("smoking_preference", sa.String(length=32), nullable=True),
        sa.Column("drinking_preference", sa.String(length=32), nullable=True),
        sa.Column("sleep_schedule", sa.String(length=32), nullable=True),
        sa.Column("cleanliness_preference", sa.String(length=32), nullable=True),
        sa.Column("food_preference", sa.String(length=32), nullable=True),
        sa.Column("work_study_routine", sa.String(length=32), nullable=True),
        sa.Column("guests_preference", sa.String(length=32), nullable=True),
        sa.Column("pets_preference", sa.String(length=32), nullable=True),
        sa.Column("roommate_arrangement", sa.String(length=32), nullable=True),
        sa.Column(
            "shared_space_expectations",
            sa.String(length=500),
            nullable=True,
        ),
        sa.Column("noise_tolerance", sa.String(length=32), nullable=True),
        sa.Column("additional_preferences", sa.String(length=1000), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", name="uq_user_profiles_user_id"),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            ondelete="CASCADE",
            name="fk_user_profiles_user_id_users",
        ),
        sa.CheckConstraint(
            "char_length(btrim(display_name)) >= 2",
            name="ck_user_profiles_display_name_nonempty",
        ),
        sa.CheckConstraint(
            "char_length(btrim(preferred_city)) >= 2",
            name="ck_user_profiles_preferred_city_nonempty",
        ),
        sa.CheckConstraint(
            "age IS NULL OR (age >= 18 AND age <= 100)",
            name="ck_user_profiles_age_range",
        ),
        sa.CheckConstraint(
            "budget_min_paise IS NULL OR budget_min_paise >= 0",
            name="ck_user_profiles_budget_min_nonnegative",
        ),
        sa.CheckConstraint(
            "budget_max_paise IS NULL OR budget_max_paise >= 0",
            name="ck_user_profiles_budget_max_nonnegative",
        ),
        sa.CheckConstraint(
            "budget_min_paise IS NULL OR budget_max_paise IS NULL OR "
            "budget_min_paise <= budget_max_paise",
            name="ck_user_profiles_budget_min_lte_max",
        ),
        sa.CheckConstraint(
            "preferred_localities IS NULL OR cardinality(preferred_localities) <= 10",
            name="ck_user_profiles_preferred_localities_max_items",
        ),
        sa.CheckConstraint(
            "occupation_category IN ('student', 'working_professional', 'other')",
            name="ck_user_profiles_occupation_category",
        ),
        sa.CheckConstraint(
            "accommodation_type IS NULL OR accommodation_type IN "
            "('shared_flat', 'private_room', 'pg_hostel', 'entire_place', 'flexible')",
            name="ck_user_profiles_accommodation_type",
        ),
        sa.CheckConstraint(
            "smoking_preference IS NULL OR smoking_preference IN "
            "('non_smoker', 'occasional', 'smoker_ok', 'no_preference')",
            name="ck_user_profiles_smoking_preference",
        ),
        sa.CheckConstraint(
            "drinking_preference IS NULL OR drinking_preference IN "
            "('non_drinker', 'social_drinker', 'drinker_ok', 'no_preference')",
            name="ck_user_profiles_drinking_preference",
        ),
        sa.CheckConstraint(
            "sleep_schedule IS NULL OR sleep_schedule IN "
            "('early_bird', 'night_owl', 'flexible')",
            name="ck_user_profiles_sleep_schedule",
        ),
        sa.CheckConstraint(
            "cleanliness_preference IS NULL OR cleanliness_preference IN "
            "('very_tidy', 'moderate', 'relaxed')",
            name="ck_user_profiles_cleanliness_preference",
        ),
        sa.CheckConstraint(
            "food_preference IS NULL OR food_preference IN "
            "('vegetarian', 'eggetarian', 'non_vegetarian', 'vegan', 'no_preference')",
            name="ck_user_profiles_food_preference",
        ),
        sa.CheckConstraint(
            "work_study_routine IS NULL OR work_study_routine IN "
            "('wfh', 'hybrid', 'office_campus', 'shift_based', 'flexible')",
            name="ck_user_profiles_work_study_routine",
        ),
        sa.CheckConstraint(
            "guests_preference IS NULL OR guests_preference IN "
            "('no_guests', 'occasional_guests', 'frequent_guests', 'flexible')",
            name="ck_user_profiles_guests_preference",
        ),
        sa.CheckConstraint(
            "pets_preference IS NULL OR pets_preference IN "
            "('no_pets', 'pet_friendly', 'has_pets')",
            name="ck_user_profiles_pets_preference",
        ),
        sa.CheckConstraint(
            "roommate_arrangement IS NULL OR roommate_arrangement IN "
            "('single_roommate', 'two_to_three', 'group_ok', 'flexible')",
            name="ck_user_profiles_roommate_arrangement",
        ),
        sa.CheckConstraint(
            "noise_tolerance IS NULL OR noise_tolerance IN "
            "('quiet', 'moderate', 'lively')",
            name="ck_user_profiles_noise_tolerance",
        ),
    )
    op.create_index(
        "ix_user_profiles_preferred_city",
        "user_profiles",
        ["preferred_city"],
    )


def downgrade() -> None:
    op.drop_index("ix_user_profiles_preferred_city", table_name="user_profiles")
    op.drop_table("user_profiles")
