from fastapi import FastAPI

from app.api.v1.endpoints import auth, users

app = FastAPI(
    title="ASHRAYA API",
    description="Backend API for the ASHRAYA roommate and shared-living platform",
    version="1.0.0",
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