from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware

from app.api.v1.endpoints import auth, profiles, users
from app.config import ALLOWED_ORIGINS

app = FastAPI(
    title="ASHRAYA API",
    description="Backend API for the ASHRAYA roommate and shared-living platform",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(ALLOWED_ORIGINS),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Token"],
    expose_headers=["X-CSRF-Token"],
    max_age=600,
)


app.include_router(
    auth.router,
    prefix="/api/v1/auth",
    tags=["Authentication"],
)
app.include_router(
    users.router,
    prefix="/api/v1/users",
    tags=["Users"],
)
app.include_router(
    profiles.router,
    prefix="/api/v1/profiles",
    tags=["Profiles"],
)

@app.get("/")
def root():
    return {
        "message": "Welcome to ASHRAYA API",
        "status": "running",
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "application": "ASHRAYA",
    }
