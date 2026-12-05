# ASHRAYA

**Find your place. Find your people.**

ASHRAYA (आश्रय) is a roommate discovery and shared-living platform concept for students and working professionals. It aims to make finding compatible roommates and suitable accommodation easier, safer, and more transparent.

> **Project status:** Early development / prototype. The current repository includes a React landing page, a FastAPI backend with initial authentication endpoints, PostgreSQL/PostGIS infrastructure, database migrations, and automated backend authentication tests. Many product features described below are planned and are not yet implemented.

## Vision

ASHRAYA brings roommate discovery and shared living together in one place. The long-term product direction includes:

- Roommate profiles and lifestyle preferences
- Explainable roommate compatibility matching
- Accommodation and room listings
- Messaging and booking requests
- Trust, safety, and verification workflows
- Shared household tools for expenses, chores, and events

The initial matching approach is intended to be transparent and preference-based. Sensitive or protected characteristics should not be used for hidden scoring.

## Technology stack

| Area | Technology |
|---|---|
| Web frontend | React, TypeScript, Vite |
| Styling | Tailwind CSS |
| Backend API | Python, FastAPI |
| Database | PostgreSQL with PostGIS |
| ORM and migrations | SQLAlchemy, Alembic |
| Authentication | Argon2 password hashing, JWT |
| Local infrastructure | Docker Compose |
| Backend tests | pytest, Testcontainers |

## Repository structure

```text
ASHRAYA/
├── apps/
│   ├── web/                 # React + TypeScript web application
│   └── admin/               # Planned admin application
├── backend/                 # FastAPI application and tests
│   ├── app/
│   ├── migrations/
│   ├── tests/
│   ├── requirements.txt
│   └── requirements-test.txt
├── ai/                      # Planned matching/AI components
├── infrastructure/
│   ├── docker/              # Local Docker Compose configuration
│   └── terraform/           # Planned infrastructure as code
├── docs/                    # Project documentation
├── .github/workflows/       # GitHub Actions workflows
├── .env.example
└── README.md
```

## Prerequisites

Install the following before running the project locally:

- Git
- Python 3.13
- Node.js and npm
- Docker Desktop with the Docker Engine running

## Local development setup

### 1. Clone the repository

```powershell
git clone https://github.com/snehasuman019/ASHRAYA.git
cd ASHRAYA
```

### 2. Configure environment variables

Create a local root `.env` file from the example:

```powershell
Copy-Item .env.example .env
```

Set a strong, private `JWT_SECRET_KEY` in the root `.env` file (at least 32 characters). Keep all real credentials in `.env`; never commit that file or share its contents. The committed `.env.example` contains placeholders only.

### 3. Start the PostgreSQL/PostGIS database

From the repository root:

```powershell
docker compose --env-file .env -f infrastructure/docker/docker-compose.yml up -d
```

The local Compose configuration publishes PostgreSQL on the port configured by `POSTGRES_PORT` (the example uses `5433`).

### 4. Set up and run the backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
alembic upgrade head
python -m uvicorn app.main:app --reload --port 8001
```

The API is available at:

- API root: http://localhost:8001/
- Health endpoint: http://localhost:8001/health
- Interactive API docs: http://localhost:8001/docs

Keep the backend terminal running.

### 5. Set up and run the web frontend

Open a second terminal:

```powershell
cd apps/web
npm install
npm run dev
```

Vite will print the local development URL, normally http://localhost:5173/.

## Running backend tests

The backend test suite uses Testcontainers to launch a disposable PostgreSQL database. **Docker Desktop must be running.** The tests are designed to use an isolated `ashraya_test` database rather than the development database.

From the repository root:

```powershell
cd backend
python -m pip install -r requirements-test.txt
python -m pytest
```

The test fixture supplies test-only settings and does not require production credentials or values from the root `.env` file. See [backend/README.md](backend/README.md) for details.

## Current implementation

- React + TypeScript landing page
- FastAPI application with initial registration and login endpoints
- Argon2 password hashing and JWT-based access authentication
- Protected current-user endpoint
- PostgreSQL database and initial Alembic migration
- Isolated PostgreSQL authentication tests using Testcontainers
- GitHub Actions workflow for backend tests

## Roadmap

1. Strengthen authentication, session handling, and abuse protection.
2. Build user profiles and lifestyle-preference onboarding.
3. Add accommodation listings and discovery.
4. Implement transparent roommate matching.
5. Add messaging, booking requests, and trust-and-safety workflows.
6. Develop shared-household management features.
7. Prepare mobile applications and production deployment.

## Security notes

ASHRAYA is under active development and is not production-ready. Do not use real personal documents, payment information, or sensitive user data in this prototype. Keep secrets out of source control, apply least-privilege access, and complete appropriate security, privacy, and legal reviews before a public launch.

## Contributing

The project is evolving. For now, keep changes focused, add or update tests for backend behavior, and run the relevant checks before opening a pull request.

## License

No open-source license has been added yet. All rights are reserved by the repository owner unless a license is subsequently published.
