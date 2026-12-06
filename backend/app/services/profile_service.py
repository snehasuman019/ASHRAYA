import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.user_profile import UserProfile
from app.schemas.profile import UserProfilePatch, UserProfilePut


class ProfileNotFoundError(Exception):
    """Raised when an authenticated user has not created a profile yet."""


class ProfileBudgetRangeError(Exception):
    """Raised when merged profile budget bounds violate min <= max."""


def _is_profile_user_id_unique_violation(exc: IntegrityError) -> bool:
    orig = exc.orig
    if orig is None:
        return False
    sqlstate = getattr(orig, "sqlstate", None)
    if sqlstate != "23505":
        return False
    diag = getattr(orig, "diag", None)
    constraint_name = getattr(diag, "constraint_name", None)
    if constraint_name is not None:
        return constraint_name == "uq_user_profiles_user_id"
    return "uq_user_profiles_user_id" in str(orig)


def _apply_profile_values(profile: UserProfile, values: dict[str, object]) -> None:
    for field_name, field_value in values.items():
        setattr(profile, field_name, field_value)


def get_profile_by_user_id(
    db: Session,
    user_id: uuid.UUID,
) -> UserProfile | None:
    return db.scalar(
        select(UserProfile).where(UserProfile.user_id == user_id)
    )


def upsert_profile(
    db: Session,
    user_id: uuid.UUID,
    payload: UserProfilePut,
) -> tuple[UserProfile, bool]:
    """Create or fully replace the authenticated user's profile."""
    profile = get_profile_by_user_id(db, user_id)
    created = profile is None
    values = payload.model_dump()

    if profile is None:
        profile = UserProfile(user_id=user_id, **values)
        db.add(profile)
    else:
        _apply_profile_values(profile, values)
        db.add(profile)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if not created or not _is_profile_user_id_unique_violation(exc):
            raise

        # A concurrent initial PUT won the insert race; reload the committed
        # row and apply this request's full PUT replacement once.
        existing = get_profile_by_user_id(db, user_id)
        if existing is None:
            raise
        _apply_profile_values(existing, values)
        db.add(existing)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise
        db.refresh(existing)
        return existing, False

    db.refresh(profile)
    return profile, created


def patch_profile(
    db: Session,
    user_id: uuid.UUID,
    payload: UserProfilePatch,
) -> UserProfile:
    """Partially update only the provided fields on an existing profile."""
    profile = get_profile_by_user_id(db, user_id)
    if profile is None:
        raise ProfileNotFoundError("Profile not found.")

    updates = payload.model_dump(exclude_unset=True)
    merged_min = updates.get("budget_min_paise", profile.budget_min_paise)
    merged_max = updates.get("budget_max_paise", profile.budget_max_paise)
    if (
        merged_min is not None
        and merged_max is not None
        and merged_min > merged_max
    ):
        raise ProfileBudgetRangeError(
            "budget_min_paise cannot exceed budget_max_paise."
        )

    for field_name, field_value in updates.items():
        setattr(profile, field_name, field_value)

    if updates:
        db.add(profile)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise
        db.refresh(profile)

    return profile
