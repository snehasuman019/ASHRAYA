# ASHRAYA backend tests

## Requirements

- Python 3.13
- Docker Desktop running locally (or an available Docker daemon)

The tests start a disposable PostgreSQL 16 container through Testcontainers. It
uses a dynamically mapped loopback port and the `ashraya_test` database. The
tests verify the target before connecting, apply the existing Alembic migrations
to that container only, roll back each test's transaction, and remove the
container at the end of the test session. They do not use the development
database, the Hotel Booking database, or the root `.env` file.

## Install test dependencies

From the repository root, create/activate the backend virtual environment and
install the test requirements:

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/Activate.ps1
python -m pip install -r backend/requirements-test.txt
```

If the virtual environment already exists, activate it instead of recreating it.

## Run tests

```powershell
Set-Location backend
python -m pytest
```

The test setup disables python-dotenv before importing the application and
supplies temporary database and JWT settings. No production credentials or
`.env` values are needed.
