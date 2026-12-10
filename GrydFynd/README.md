# GrydFynd — Smart Turf Booking & Management System

> Multi-tenant SaaS platform connecting sports facility owners with players across India.
> Prevents double bookings by treating the owner's calendar as the single source of truth.

---

## Prerequisites

| Tool | Minimum Version | Install |
|------|----------------|---------|
| Java | 21+ | [adoptium.net](https://adoptium.net) |
| Maven | 3.9+ | [maven.apache.org](https://maven.apache.org) or via Maven Wrapper |
| Node.js | 18+ | [nodejs.org](https://nodejs.org) |
| npm | 9+ | Bundled with Node.js |
| Docker Desktop | Latest | [docker.com](https://www.docker.com) |
| Git | 2.x | [git-scm.com](https://git-scm.com) |

---

## Project Structure

```
grydfynd/
├── backend/                    ← Spring Boot 3 — Java 21
│   ├── pom.xml
│   ├── src/main/java/com/grydfynd/
│   │   ├── GrydFyndApplication.java
│   │   ├── config/             ← CORS, Jackson, future Security
│   │   ├── common/exception/   ← Global error handling
│   │   └── health/             ← GET /api/v1/health
│   └── src/main/resources/
│       ├── application.yml     ← Base configuration
│       ├── application-dev.yml ← Dev profile (uses .env vars)
│       └── db/migration/       ← Flyway SQL migrations
├── frontend/                   ← Next.js 14, TypeScript, Tailwind
│   └── src/
│       ├── app/                ← App Router pages
│       ├── components/ui/      ← Reusable UI components
│       ├── hooks/              ← Custom React hooks
│       ├── lib/api/            ← Typed backend API client
│       └── types/              ← Shared TypeScript types
├── infrastructure/
│   └── docker-compose.yml      ← PostgreSQL 16 + pgAdmin
├── docs/
│   ├── architecture.md         ← System design & constraints
│   ├── milestones.md           ← Phase tracking
│   └── development-log.md      ← Change log
├── .env.example                ← Environment variable template
└── README.md
```

---

## Quick Start (Phase 1)

### Step 1 — Environment configuration

```bash
cp .env.example .env
# Edit .env with your values (or use defaults for local dev)
```

### Step 2 — Start PostgreSQL

```bash
cd infrastructure

# Start PostgreSQL (runs on port 5432)
docker compose up -d

# Verify it's healthy (wait ~20 seconds for first start)
docker compose ps
# Expected: grydfynd_postgres  running (healthy)

# View logs if needed
docker compose logs -f db
```

### Step 3 — Start the backend

**Windows PowerShell:**
```powershell
cd backend

# Set environment variables (or use a .env loader)
$env:SPRING_PROFILES_ACTIVE = "dev"
$env:DB_HOST = "localhost"
$env:DB_PORT = "5432"
$env:DB_NAME = "grydfynd"
$env:DB_USERNAME = "grydfynd_user"
$env:DB_PASSWORD = "grydfynd_pass"

# Build
mvn clean package -DskipTests

# Run
java -jar target/grydfynd-backend-0.0.1-SNAPSHOT.jar
```

**macOS / Linux / WSL:**
```bash
cd backend
export SPRING_PROFILES_ACTIVE=dev
export DB_HOST=localhost DB_PORT=5432 DB_NAME=grydfynd
export DB_USERNAME=grydfynd_user DB_PASSWORD=grydfynd_pass

mvn clean package -DskipTests
java -jar target/grydfynd-backend-0.0.1-SNAPSHOT.jar
```

> **Optional Razorpay Test Mode:** Set `PAYMENT_GATEWAY_ENABLED=true`, `RAZORPAY_TEST_MODE=true`, `RAZORPAY_KEY_ID`, and `RAZORPAY_KEY_SECRET` (your own Razorpay Test Mode keys) in `.env` before starting the backend to enable Razorpay Hosted Checkout on `/checkout/[bookingId]`.

### Demo Login Accounts (Seeded Automatically in `dev` Profile)

| Portal | Role | Email | Password |
|---|---|---|---|
| Player (`/login`) | Customer | `player@grydfynd.in` | `Player@123` |
| Partner (`/login?role=owner`) | Venue Owner | `demo-partner@grydfynd.in` | `DemoPass@123` |
| Partner (`/login?role=owner`) | Venue Manager | `manager@grydfynd.in` | `Staff@123` |
| Partner (`/login?role=owner`) | Ground Staff | `staff@grydfynd.in` | `Staff@123` |

**Expected startup output:**
```
GrydFynd backend started successfully
Health: http://localhost:8080/api/v1/health
Actuator: http://localhost:8080/actuator/health
```

### Step 4 — Start the frontend

```bash
cd frontend

# Install dependencies (first time)
npm install

# Start development server
npm run dev
```

Open: **http://localhost:3000**

---

## API Endpoints (Phase 1)

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| `GET` | `/api/v1/health` | Backend health status | Public |
| `GET` | `/actuator/health` | Spring Actuator health (infrastructure detail) | Public (dev) |
| `GET` | `/actuator/info` | Application info | Public (dev) |

**Health response:**
```json
{
  "status": "UP",
  "service": "grydfynd-backend"
}
```

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `SPRING_PROFILES_ACTIVE` | `dev` | Active Spring profile |
| `DB_HOST` | `localhost` | PostgreSQL host |
| `DB_PORT` | `5432` | PostgreSQL port |
| `DB_NAME` | `grydfynd` | Database name |
| `DB_USERNAME` | `grydfynd_user` | Database user |
| `DB_PASSWORD` | *(required)* | Database password |
| `SERVER_PORT` | `8080` | Backend HTTP port |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:3000` | Allowed CORS origins |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8080` | Backend URL for frontend |

---

## Docker Commands

```bash
# Start services
docker compose -f infrastructure/docker-compose.yml up -d

# Start services + pgAdmin UI (port 5050)
docker compose -f infrastructure/docker-compose.yml --profile tools up -d

# Stop (preserves data)
docker compose -f infrastructure/docker-compose.yml down

# Stop and delete ALL data (careful!)
docker compose -f infrastructure/docker-compose.yml down -v

# Check status
docker compose -f infrastructure/docker-compose.yml ps

# Connect to PostgreSQL directly
docker exec -it grydfynd_postgres psql -U grydfynd_user -d grydfynd

# View Flyway migration history
docker exec -it grydfynd_postgres psql -U grydfynd_user -d grydfynd \
  -c "SELECT version, description, installed_on, success FROM flyway_schema_history;"
```

---

## Running Tests

```bash
# Backend tests (requires Docker or running PostgreSQL)
cd backend
mvn test

# Frontend type check
cd frontend
npm run type-check

# Frontend lint
cd frontend
npm run lint

# Frontend production build check
cd frontend
npm run build
```

---

## Troubleshooting

### "Connection refused" on PostgreSQL
1. `docker compose -f infrastructure/docker-compose.yml ps` — is `grydfynd_postgres` healthy?
2. Wait 20–30 seconds for first container startup.
3. Check `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD` match docker-compose.yml.

### "Flyway migration failed"
1. The PostgreSQL user must have `CREATE EXTENSION` privilege (the default superuser does).
2. Check logs: `docker compose logs db`
3. If the database is corrupted: `docker compose down -v && docker compose up -d` (deletes data).

### "Port 8080 already in use"
```powershell
# Windows: find and kill the process
netstat -ano | findstr :8080
taskkill /PID <pid> /F
```

### Maven wrapper not executable (Linux/macOS)
```bash
chmod +x backend/mvnw
```

### Frontend "Module not found"
```bash
cd frontend && npm install
```

---

## Architecture Reference

See [`docs/architecture.md`](docs/architecture.md) for the full system design,
technology decisions, and constraints.

## Development Roadmap

See [`docs/milestones.md`](docs/milestones.md) for the 10-phase development plan.
