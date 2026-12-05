from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import AuthenticatedPrincipal, get_current_principal
from app.config import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    ALLOWED_ORIGINS,
    REFRESH_COOKIE_NAME,
    REFRESH_COOKIE_PATH,
    REFRESH_COOKIE_SAMESITE,
    REFRESH_COOKIE_SECURE,
    REFRESH_TOKEN_LIFETIME_DAYS,
)
from app.core.security import (
    create_access_token,
    create_refresh_csrf_token,
    hash_password,
    needs_rehash,
    verify_refresh_csrf_token,
    verify_password,
)
from app.database import get_db
from app.models.user import User
from app.schemas.user import (
    UserLogin,
    UserRegister,
    UserResponse,
    TokenResponse,
)
from app.services.session_service import (
    SessionAuthenticationError,
    create_user_session,
    revoke_all_user_sessions,
    revoke_user_session,
    rotate_refresh_token,
)


router = APIRouter()


def _require_allowed_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    if origin not in ALLOWED_ORIGINS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Request origin is not allowed.",
        )


def _set_refresh_cookie(
    response: Response,
    raw_refresh_token: str,
    user_session,
) -> None:
    refresh_expires_at = min(
        user_session.last_activity_at
        + timedelta(days=REFRESH_TOKEN_LIFETIME_DAYS),
        user_session.expires_at,
    )
    max_age = max(
        0,
        int((refresh_expires_at - datetime.now(timezone.utc)).total_seconds()),
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=raw_refresh_token,
        max_age=max_age,
        path=REFRESH_COOKIE_PATH,
        secure=REFRESH_COOKIE_SECURE,
        httponly=True,
        samesite=REFRESH_COOKIE_SAMESITE,
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path=REFRESH_COOKIE_PATH,
        secure=REFRESH_COOKIE_SECURE,
        httponly=True,
        samesite=REFRESH_COOKIE_SAMESITE,
    )


def _refresh_authentication_failure() -> HTTPException:
    clear_response = Response()
    _clear_refresh_cookie(clear_response)
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired refresh token.",
        headers={
            "WWW-Authenticate": "Bearer",
            "Set-Cookie": clear_response.headers["set-cookie"],
        },
    )


def _set_csrf_response_header(response: Response, raw_refresh_token: str) -> None:
    response.headers["X-CSRF-Token"] = create_refresh_csrf_token(raw_refresh_token)
    response.headers["Cache-Control"] = "no-store"


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_user(
    user_data: UserRegister,
    db: Session = Depends(get_db),
):
    existing_user = db.scalar(
        select(User).where(User.email == user_data.email)
    )

    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    new_user = User(
        email=user_data.email,
        hashed_password=hash_password(user_data.password),
    )

    try:
        db.add(new_user)
        db.commit()
        db.refresh(new_user)

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    return new_user


@router.post(
    "/login",
    response_model=TokenResponse,
)
def login_user(
    user_data: UserLogin,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    _require_allowed_origin(request)

    user = db.scalar(
        select(User).where(User.email == user_data.email)
    )

    if not user or not verify_password(
        user_data.password,
        user.hashed_password,
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is inactive.",
        )

    if needs_rehash(user.hashed_password):
        user.hashed_password = hash_password(user_data.password)
        db.add(user)
        db.commit()
        db.refresh(user)

    user_session, raw_refresh_token = create_user_session(db, user.id)
    access_token = create_access_token(subject=str(user.id), sid=user_session.id)
    _set_refresh_cookie(response, raw_refresh_token, user_session)
    _set_csrf_response_header(response, raw_refresh_token)

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


@router.get("/csrf", status_code=status.HTTP_204_NO_CONTENT)
def csrf_bootstrap(
    request: Request,
    response: Response,
):
    _require_allowed_origin(request)
    raw_refresh_token = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh_token:
        raise _refresh_authentication_failure()

    try:
        _set_csrf_response_header(response, raw_refresh_token)
    except ValueError:
        raise _refresh_authentication_failure() from None
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.post("/refresh", response_model=TokenResponse)
def refresh_access_token(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    _require_allowed_origin(request)
    raw_refresh_token = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh_token:
        raise _refresh_authentication_failure()

    supplied_csrf_token = request.headers.get("X-CSRF-Token")
    if not verify_refresh_csrf_token(raw_refresh_token, supplied_csrf_token):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CSRF validation failed.",
        )

    try:
        user_session, next_raw_refresh_token = rotate_refresh_token(
            db,
            raw_refresh_token,
        )
    except SessionAuthenticationError:
        raise _refresh_authentication_failure() from None

    access_token = create_access_token(
        subject=str(user_session.user_id),
        sid=user_session.id,
    )
    _set_refresh_cookie(response, next_raw_refresh_token, user_session)
    _set_csrf_response_header(response, next_raw_refresh_token)
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout_current_session(
    response: Response,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    revoke_user_session(db, principal.user.id, principal.session.id)
    _clear_refresh_cookie(response)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
def logout_all_sessions(
    response: Response,
    principal: AuthenticatedPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    revoke_all_user_sessions(db, principal.user.id)
    _clear_refresh_cookie(response)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response
