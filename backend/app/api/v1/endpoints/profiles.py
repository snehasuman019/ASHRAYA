from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.database import get_db
from app.models.user import User
from app.schemas.profile import (
    UserProfilePatch,
    UserProfilePut,
    UserProfileResponse,
)
from app.services.profile_service import (
    ProfileBudgetRangeError,
    ProfileNotFoundError,
    get_profile_by_user_id,
    patch_profile,
    upsert_profile,
)


router = APIRouter()


@router.get(
    "/me",
    response_model=UserProfileResponse,
)
def read_my_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = get_profile_by_user_id(db, current_user.id)
    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found.",
        )
    return profile


@router.put(
    "/me",
    response_model=UserProfileResponse,
)
def upsert_my_profile(
    profile_data: UserProfilePut,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile, created = upsert_profile(db, current_user.id, profile_data)
    response.status_code = (
        status.HTTP_201_CREATED if created else status.HTTP_200_OK
    )
    return profile


@router.patch(
    "/me",
    response_model=UserProfileResponse,
)
def patch_my_profile(
    profile_data: UserProfilePatch,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return patch_profile(db, current_user.id, profile_data)
    except ProfileNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found.",
        ) from None
    except ProfileBudgetRangeError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from None
