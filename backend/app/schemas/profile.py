import ipaddress
import re
import uuid
from datetime import date, datetime
from typing import Any, Literal
from urllib.parse import urlsplit

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from app.models.user_profile import (
    ACCOMMODATION_TYPES,
    CLEANLINESS_PREFERENCES,
    DRINKING_PREFERENCES,
    FOOD_PREFERENCES,
    GUESTS_PREFERENCES,
    NOISE_TOLERANCES,
    OCCUPATION_CATEGORIES,
    PETS_PREFERENCES,
    ROOMMATE_ARRANGEMENTS,
    SLEEP_SCHEDULES,
    SMOKING_PREFERENCES,
    WORK_STUDY_ROUTINES,
)


OccupationCategory = Literal["student", "working_professional", "other"]
AccommodationType = Literal[
    "shared_flat",
    "private_room",
    "pg_hostel",
    "entire_place",
    "flexible",
]
SmokingPreference = Literal["non_smoker", "occasional", "smoker_ok", "no_preference"]
DrinkingPreference = Literal[
    "non_drinker",
    "social_drinker",
    "drinker_ok",
    "no_preference",
]
SleepSchedule = Literal["early_bird", "night_owl", "flexible"]
CleanlinessPreference = Literal["very_tidy", "moderate", "relaxed"]
FoodPreference = Literal[
    "vegetarian",
    "eggetarian",
    "non_vegetarian",
    "vegan",
    "no_preference",
]
WorkStudyRoutine = Literal["wfh", "hybrid", "office_campus", "shift_based", "flexible"]
GuestsPreference = Literal[
    "no_guests",
    "occasional_guests",
    "frequent_guests",
    "flexible",
]
PetsPreference = Literal["no_pets", "pet_friendly", "has_pets"]
RoommateArrangement = Literal[
    "single_roommate",
    "two_to_three",
    "group_ok",
    "flexible",
]
NoiseTolerance = Literal["quiet", "moderate", "lively"]

MAX_MONTHLY_BUDGET_PAISE = 1_000_000_000
MIN_MOVE_IN_DATE = date(2020, 1, 1)
MAX_MOVE_IN_DATE = date(2100, 12, 31)


def _has_disallowed_control_chars(value: str, *, allow_newlines: bool) -> bool:
    for char in value:
        code = ord(char)
        if allow_newlines and char in {"\n", "\r"}:
            continue
        if code < 0x20 or code == 0x7F:
            return True
    return False


def _clean_text(
    value: Any,
    *,
    field_name: str,
    min_length: int,
    max_length: int,
    required: bool,
    allow_newlines: bool = False,
) -> str | None:
    if value is None:
        if required:
            raise ValueError(f"{field_name} is required.")
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a string.")

    cleaned = value.strip()
    if not cleaned:
        if required:
            raise ValueError(f"{field_name} must not be empty.")
        return None

    if _has_disallowed_control_chars(cleaned, allow_newlines=allow_newlines):
        raise ValueError(f"{field_name} contains unsupported control characters.")

    if len(cleaned) < min_length:
        raise ValueError(
            f"{field_name} must be at least {min_length} characters long."
        )
    if len(cleaned) > max_length:
        raise ValueError(
            f"{field_name} must be at most {max_length} characters long."
        )
    return cleaned


def _parse_strict_optional_int(
    value: Any,
    *,
    field_name: str,
    minimum: int,
    maximum: int,
) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool) or isinstance(value, float) or not isinstance(value, int):
        raise ValueError(f"{field_name} must be an integer.")
    if value < minimum or value > maximum:
        raise ValueError(f"{field_name} must be between {minimum} and {maximum}.")
    return value


def _is_disallowed_ip_address(address: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    candidates = [address]
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        candidates.append(address.ipv4_mapped)
    return any(
        candidate.is_loopback
        or candidate.is_private
        or candidate.is_link_local
        or candidate.is_reserved
        or candidate.is_multicast
        or candidate.is_unspecified
        or not candidate.is_global
        for candidate in candidates
    )


def _validate_photo_url(value: Any) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("profile_photo_url must be a string.")
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 512:
        raise ValueError("profile_photo_url must be at most 512 characters long.")
    if any(ord(ch) <= 0x20 or ord(ch) == 0x7F or ch.isspace() for ch in cleaned):
        raise ValueError("profile_photo_url must not contain spaces or control characters.")

    try:
        parsed = urlsplit(cleaned)
        hostname = parsed.hostname
        port = parsed.port
    except ValueError:
        raise ValueError("profile_photo_url must be a valid HTTPS URL.") from None

    if (
        parsed.scheme.lower() != "https"
        or not parsed.netloc
        or not hostname
        or parsed.username is not None
        or parsed.password is not None
        or "@" in parsed.netloc
        or "%" in parsed.netloc
        or parsed.netloc.endswith(":")
    ):
        raise ValueError("profile_photo_url must be a valid HTTPS URL without credentials.")

    if port is not None and not 1 <= port <= 65535:
        raise ValueError("profile_photo_url contains an invalid port.")

    try:
        address = ipaddress.ip_address(hostname)
    except ValueError:
        if re.fullmatch(r"[0-9.]+", hostname):
            raise ValueError("profile_photo_url contains an invalid hostname.") from None
        try:
            normalized_host = hostname.encode("idna").decode("ascii").lower()
            normalized_host.encode("ascii").decode("idna")
        except UnicodeError:
            raise ValueError("profile_photo_url contains an invalid hostname.") from None

        dns_name = normalized_host[:-1] if normalized_host.endswith(".") else normalized_host
        labels = dns_name.split(".")
        if (
            not dns_name
            or len(dns_name) > 253
            or "." not in dns_name
            or dns_name == "localhost"
            or dns_name.endswith((".localhost", ".local", ".internal", ".localdomain"))
            or any(
                not label
                or len(label) > 63
                or re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?", label) is None
                for label in labels
            )
        ):
            raise ValueError("profile_photo_url must include a valid public domain name.")
    else:
        if _is_disallowed_ip_address(address):
            raise ValueError("profile_photo_url must not target local or non-public IP addresses.")

    return cleaned


def _normalize_localities(value: Any) -> list[str] | None:
    if value is None:
        return None
    if not isinstance(value, list):
        raise ValueError("preferred_localities must be a list of strings.")

    normalized: list[str] = []
    seen_folded: set[str] = set()
    for item in value:
        cleaned = _clean_text(
            item,
            field_name="preferred_localities item",
            min_length=1,
            max_length=100,
            required=True,
            allow_newlines=False,
        )
        assert cleaned is not None
        folded = cleaned.casefold()
        if folded not in seen_folded:
            seen_folded.add(folded)
            normalized.append(cleaned)

    if len(normalized) > 10:
        raise ValueError("preferred_localities can contain at most 10 areas.")
    return normalized or None


def _validate_move_in_date(value: Any) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        raise ValueError("preferred_move_in_date must be a calendar date (YYYY-MM-DD).")
    if isinstance(value, str):
        if "T" in value or " " in value.strip():
            raise ValueError(
                "preferred_move_in_date must be a calendar date (YYYY-MM-DD)."
            )
        try:
            parsed = date.fromisoformat(value.strip())
        except ValueError as exc:
            raise ValueError(
                "preferred_move_in_date must be a valid ISO date (YYYY-MM-DD)."
            ) from exc
    elif isinstance(value, date):
        parsed = value
    else:
        raise ValueError("preferred_move_in_date must be a valid ISO date (YYYY-MM-DD).")

    if parsed < MIN_MOVE_IN_DATE or parsed > MAX_MOVE_IN_DATE:
        raise ValueError(
            f"preferred_move_in_date must be between {MIN_MOVE_IN_DATE} and {MAX_MOVE_IN_DATE}."
        )
    return parsed


def _validate_enum_choice(
    value: Any,
    *,
    field_name: str,
    allowed: tuple[str, ...],
    required: bool,
) -> str | None:
    if value is None:
        if required:
            raise ValueError(f"{field_name} is required.")
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a string.")
    cleaned = value.strip()
    if not cleaned:
        if required:
            raise ValueError(f"{field_name} is required.")
        return None
    if cleaned not in allowed:
        raise ValueError(f"{field_name} must be one of: {', '.join(allowed)}.")
    return cleaned


class _ProfileFieldValidatorsMixin(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @field_validator("bio", mode="before", check_fields=False)
    @classmethod
    def validate_bio(cls, value: Any) -> str | None:
        return _clean_text(
            value,
            field_name="bio",
            min_length=1,
            max_length=1000,
            required=False,
            allow_newlines=True,
        )

    @field_validator("profile_photo_url", mode="before", check_fields=False)
    @classmethod
    def validate_profile_photo_url(cls, value: Any) -> str | None:
        return _validate_photo_url(value)

    @field_validator("age", mode="before", check_fields=False)
    @classmethod
    def validate_age(cls, value: Any) -> int | None:
        return _parse_strict_optional_int(
            value,
            field_name="age",
            minimum=18,
            maximum=100,
        )

    @field_validator("organization_name", mode="before", check_fields=False)
    @classmethod
    def validate_organization_name(cls, value: Any) -> str | None:
        return _clean_text(
            value,
            field_name="organization_name",
            min_length=1,
            max_length=160,
            required=False,
        )

    @field_validator("role_or_course", mode="before", check_fields=False)
    @classmethod
    def validate_role_or_course(cls, value: Any) -> str | None:
        return _clean_text(
            value,
            field_name="role_or_course",
            min_length=1,
            max_length=160,
            required=False,
        )

    @field_validator("preferred_localities", mode="before", check_fields=False)
    @classmethod
    def validate_preferred_localities(cls, value: Any) -> list[str] | None:
        return _normalize_localities(value)

    @field_validator("budget_min_paise", mode="before", check_fields=False)
    @classmethod
    def validate_budget_min_paise(cls, value: Any) -> int | None:
        return _parse_strict_optional_int(
            value,
            field_name="budget_min_paise",
            minimum=0,
            maximum=MAX_MONTHLY_BUDGET_PAISE,
        )

    @field_validator("budget_max_paise", mode="before", check_fields=False)
    @classmethod
    def validate_budget_max_paise(cls, value: Any) -> int | None:
        return _parse_strict_optional_int(
            value,
            field_name="budget_max_paise",
            minimum=0,
            maximum=MAX_MONTHLY_BUDGET_PAISE,
        )

    @field_validator("preferred_move_in_date", mode="before", check_fields=False)
    @classmethod
    def validate_preferred_move_in_date(cls, value: Any) -> date | None:
        return _validate_move_in_date(value)

    @field_validator("accommodation_type", mode="before", check_fields=False)
    @classmethod
    def validate_accommodation_type(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="accommodation_type",
            allowed=ACCOMMODATION_TYPES,
            required=False,
        )

    @field_validator("smoking_preference", mode="before", check_fields=False)
    @classmethod
    def validate_smoking_preference(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="smoking_preference",
            allowed=SMOKING_PREFERENCES,
            required=False,
        )

    @field_validator("drinking_preference", mode="before", check_fields=False)
    @classmethod
    def validate_drinking_preference(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="drinking_preference",
            allowed=DRINKING_PREFERENCES,
            required=False,
        )

    @field_validator("sleep_schedule", mode="before", check_fields=False)
    @classmethod
    def validate_sleep_schedule(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="sleep_schedule",
            allowed=SLEEP_SCHEDULES,
            required=False,
        )

    @field_validator("cleanliness_preference", mode="before", check_fields=False)
    @classmethod
    def validate_cleanliness_preference(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="cleanliness_preference",
            allowed=CLEANLINESS_PREFERENCES,
            required=False,
        )

    @field_validator("food_preference", mode="before", check_fields=False)
    @classmethod
    def validate_food_preference(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="food_preference",
            allowed=FOOD_PREFERENCES,
            required=False,
        )

    @field_validator("work_study_routine", mode="before", check_fields=False)
    @classmethod
    def validate_work_study_routine(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="work_study_routine",
            allowed=WORK_STUDY_ROUTINES,
            required=False,
        )

    @field_validator("guests_preference", mode="before", check_fields=False)
    @classmethod
    def validate_guests_preference(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="guests_preference",
            allowed=GUESTS_PREFERENCES,
            required=False,
        )

    @field_validator("pets_preference", mode="before", check_fields=False)
    @classmethod
    def validate_pets_preference(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="pets_preference",
            allowed=PETS_PREFERENCES,
            required=False,
        )

    @field_validator("roommate_arrangement", mode="before", check_fields=False)
    @classmethod
    def validate_roommate_arrangement(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="roommate_arrangement",
            allowed=ROOMMATE_ARRANGEMENTS,
            required=False,
        )

    @field_validator("shared_space_expectations", mode="before", check_fields=False)
    @classmethod
    def validate_shared_space_expectations(cls, value: Any) -> str | None:
        return _clean_text(
            value,
            field_name="shared_space_expectations",
            min_length=1,
            max_length=500,
            required=False,
            allow_newlines=True,
        )

    @field_validator("noise_tolerance", mode="before", check_fields=False)
    @classmethod
    def validate_noise_tolerance(cls, value: Any) -> str | None:
        return _validate_enum_choice(
            value,
            field_name="noise_tolerance",
            allowed=NOISE_TOLERANCES,
            required=False,
        )

    @field_validator("additional_preferences", mode="before", check_fields=False)
    @classmethod
    def validate_additional_preferences(cls, value: Any) -> str | None:
        return _clean_text(
            value,
            field_name="additional_preferences",
            min_length=1,
            max_length=1000,
            required=False,
            allow_newlines=True,
        )


class UserProfilePut(_ProfileFieldValidatorsMixin):
    display_name: str = Field(min_length=2, max_length=80)
    bio: str | None = None
    profile_photo_url: str | None = None
    age: int | None = None
    occupation_category: OccupationCategory
    organization_name: str | None = None
    role_or_course: str | None = None

    preferred_city: str = Field(min_length=2, max_length=100)
    preferred_localities: list[str] | None = None
    budget_min_paise: int | None = None
    budget_max_paise: int | None = None
    preferred_move_in_date: date | None = None
    accommodation_type: AccommodationType | None = None

    smoking_preference: SmokingPreference | None = None
    drinking_preference: DrinkingPreference | None = None
    sleep_schedule: SleepSchedule | None = None
    cleanliness_preference: CleanlinessPreference | None = None
    food_preference: FoodPreference | None = None
    work_study_routine: WorkStudyRoutine | None = None
    guests_preference: GuestsPreference | None = None
    pets_preference: PetsPreference | None = None

    roommate_arrangement: RoommateArrangement | None = None
    shared_space_expectations: str | None = None
    noise_tolerance: NoiseTolerance | None = None
    additional_preferences: str | None = None

    @field_validator("display_name", mode="before")
    @classmethod
    def validate_display_name(cls, value: Any) -> str:
        cleaned = _clean_text(
            value,
            field_name="display_name",
            min_length=2,
            max_length=80,
            required=True,
        )
        assert cleaned is not None
        return cleaned

    @field_validator("preferred_city", mode="before")
    @classmethod
    def validate_preferred_city(cls, value: Any) -> str:
        cleaned = _clean_text(
            value,
            field_name="preferred_city",
            min_length=2,
            max_length=100,
            required=True,
        )
        assert cleaned is not None
        return cleaned

    @field_validator("occupation_category", mode="before")
    @classmethod
    def validate_occupation_category(cls, value: Any) -> str:
        cleaned = _validate_enum_choice(
            value,
            field_name="occupation_category",
            allowed=OCCUPATION_CATEGORIES,
            required=True,
        )
        assert cleaned is not None
        return cleaned

    @model_validator(mode="after")
    def validate_budget_range(self) -> "UserProfilePut":
        if (
            self.budget_min_paise is not None
            and self.budget_max_paise is not None
            and self.budget_min_paise > self.budget_max_paise
        ):
            raise ValueError("budget_min_paise cannot exceed budget_max_paise.")
        return self


class UserProfilePatch(_ProfileFieldValidatorsMixin):
    display_name: str | None = None
    bio: str | None = None
    profile_photo_url: str | None = None
    age: int | None = None
    occupation_category: OccupationCategory | None = None
    organization_name: str | None = None
    role_or_course: str | None = None

    preferred_city: str | None = None
    preferred_localities: list[str] | None = None
    budget_min_paise: int | None = None
    budget_max_paise: int | None = None
    preferred_move_in_date: date | None = None
    accommodation_type: AccommodationType | None = None

    smoking_preference: SmokingPreference | None = None
    drinking_preference: DrinkingPreference | None = None
    sleep_schedule: SleepSchedule | None = None
    cleanliness_preference: CleanlinessPreference | None = None
    food_preference: FoodPreference | None = None
    work_study_routine: WorkStudyRoutine | None = None
    guests_preference: GuestsPreference | None = None
    pets_preference: PetsPreference | None = None

    roommate_arrangement: RoommateArrangement | None = None
    shared_space_expectations: str | None = None
    noise_tolerance: NoiseTolerance | None = None
    additional_preferences: str | None = None

    @field_validator("display_name", mode="before")
    @classmethod
    def validate_display_name(cls, value: Any) -> str:
        cleaned = _clean_text(
            value,
            field_name="display_name",
            min_length=2,
            max_length=80,
            required=True,
        )
        assert cleaned is not None
        return cleaned

    @field_validator("preferred_city", mode="before")
    @classmethod
    def validate_preferred_city(cls, value: Any) -> str:
        cleaned = _clean_text(
            value,
            field_name="preferred_city",
            min_length=2,
            max_length=100,
            required=True,
        )
        assert cleaned is not None
        return cleaned

    @field_validator("occupation_category", mode="before")
    @classmethod
    def validate_occupation_category(cls, value: Any) -> str:
        cleaned = _validate_enum_choice(
            value,
            field_name="occupation_category",
            allowed=OCCUPATION_CATEGORIES,
            required=True,
        )
        assert cleaned is not None
        return cleaned

    @model_validator(mode="after")
    def validate_budget_range(self) -> "UserProfilePatch":
        if (
            self.budget_min_paise is not None
            and self.budget_max_paise is not None
            and self.budget_min_paise > self.budget_max_paise
        ):
            raise ValueError("budget_min_paise cannot exceed budget_max_paise.")
        return self


class UserProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    display_name: str
    bio: str | None
    profile_photo_url: str | None
    age: int | None
    occupation_category: OccupationCategory
    organization_name: str | None
    role_or_course: str | None

    preferred_city: str
    preferred_localities: list[str] | None
    budget_min_paise: int | None
    budget_max_paise: int | None
    preferred_move_in_date: date | None
    accommodation_type: AccommodationType | None

    smoking_preference: SmokingPreference | None
    drinking_preference: DrinkingPreference | None
    sleep_schedule: SleepSchedule | None
    cleanliness_preference: CleanlinessPreference | None
    food_preference: FoodPreference | None
    work_study_routine: WorkStudyRoutine | None
    guests_preference: GuestsPreference | None
    pets_preference: PetsPreference | None

    roommate_arrangement: RoommateArrangement | None
    shared_space_expectations: str | None
    noise_tolerance: NoiseTolerance | None
    additional_preferences: str | None

    created_at: datetime
    updated_at: datetime
