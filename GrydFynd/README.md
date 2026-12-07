# GrydFynd — Smart Turf Booking & Management System

> Multi-tenant SaaS platform connecting sports facility owners with players across India.
> Prevents double bookings using PostgreSQL 16 + PostGIS, slot exclusion constraints, and a two-phase reservation & Cashfree payment workflow.

---

## Prerequisites

| Tool | Minimum Version | Install |
|------|----------------|---------|
| Java | 21+ | [adoptium.net](https://adoptium.net) |
| Maven | 3.9+ | [maven.apache.org](https://maven.apache.org) or via Maven Wrapper (`./mvnw`) |
| Node.js | 18+ | [nodejs.org](https://nodejs.org) |
| npm | 9+ | Bundled with Node.js |
| Docker Desktop | Latest | [docker.com](https://www.docker.com) |
| Git | 2.x | [git-scm.com](https://git-scm.com) |

---

## Project Structure

```
GrydFynd/
├── backend/                    <- Spring Boot 3 (Java 21)
│   ├── Dockerfile
│   ├── pom.xml
│   └── src/main/
│       ├── java/com/grydfynd/  <- Auth, venues, slots, bookings, payments (Cashfree), finance, webhooks
│       └── resources/
│           ├── application.yml
│           ├── application-dev.yml
│           ├── application-prod.yml
│           └── db/migration/   <- Flyway SQL migrations (V1..V14)
├── frontend/                   <- Next.js 14, React 18, TypeScript, Tailwind CSS
│   ├── Dockerfile
│   └── src/
│       ├── app/                <- App Router pages (including /checkout/[bookingId] & /result)
│       ├── components/
│       ├── hooks/
│       ├── lib/
│       └── types/
├── infrastructure/
│   └── docker-compose.yml      <- PostGIS 16 (postgis/postgis:16-3.4-alpine) + optional pgAdmin
├── DEPLOYMENT.md               <- Production & Docker deployment guide
├── PAYMENT_SETUP.md            <- Cashfree Sandbox setup & webhook verification guide
├── SECURITY.md                 <- JWT, cookie SameSite/Secure, CORS & secret hygiene
├── .env.example                <- Complete environment variable template
└── README.md
```

---

## Quick Start (Local Development)

### Step 1 — Environment configuration

```bash
cp .env.example .env
```

Fill in at minimum:
- `DB_PASSWORD` (required by Docker Compose & backend)
- `JWT_SECRET` (required, minimum 32 bytes; generate with `openssl rand -hex 32`)
- `CASHFREE_APP_ID` and `CASHFREE_SECRET_KEY` (if testing live Cashfree Sandbox checkout with `PAYMENT_GATEWAY_ENABLED=true`)

### Step 2 — Start PostgreSQL + PostGIS

```bash
docker compose --env-file .env -f infrastructure/docker-compose.yml up -d

# Verify healthy status
docker compose --env-file .env -f infrastructure/docker-compose.yml ps
```

### Step 3 — Start the backend

**Windows PowerShell:**
```powershell
cd backend

$env:SPRING_PROFILES_ACTIVE = "dev"
$env:DB_HOST = "localhost"
$env:DB_PORT = "5432"
$env:DB_NAME = "grydfynd"
$env:DB_USERNAME = "grydfynd_user"
$env:DB_PASSWORD = "<your-db-password>"
$env:JWT_SECRET = "<your-64-char-hex-secret>"

.\mvnw.cmd clean package -DskipTests
java -jar target/grydfynd-backend-0.0.1-SNAPSHOT.jar
```

**macOS / Linux / WSL:**
```bash
cd backend
export SPRING_PROFILES_ACTIVE=dev
export DB_HOST=localhost DB_PORT=5432 DB_NAME=grydfynd
export DB_USERNAME=grydfynd_user DB_PASSWORD="<your-db-password>"
export JWT_SECRET="<your-64-char-hex-secret>"

./mvnw clean package -DskipTests
java -jar target/grydfynd-backend-0.0.1-SNAPSHOT.jar
```

### Step 4 — Start the frontend

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:3000**.

---

## Payment Gateway (Cashfree Sandbox)

GrydFynd uses **Cashfree Payments (Sandbox Mode, API `2025-01-01`)** with Cashfree Web Checkout JS SDK v3:
- Orders & sessions are created server-side via `POST /orders` (`payment_session_id` returned to Next.js).
- Payment status is verified server-side via `GET /orders/{order_id}/payments`.
- Webhooks are received at `POST /api/v1/webhooks/cashfree` and verified with HMAC-SHA256 (`x-webhook-signature` + `x-webhook-timestamp`).

See [PAYMENT_SETUP.md](PAYMENT_SETUP.md) for sandbox test credentials, simulated vs sandbox mode toggles, and webhook setup.

---

## Core Environment Variables

See [`.env.example`](.env.example) for the complete list of supported variables.

| Variable | Default / Example | Description |
|----------|-------------------|-------------|
| `SPRING_PROFILES_ACTIVE` | `dev` (use `prod` in production) | Active Spring Boot profile |
| `DB_HOST` / `DB_PORT` / `DB_NAME` | `localhost` / `5432` / `grydfynd` | PostgreSQL 16 + PostGIS connection |
| `DB_USERNAME` / `DB_PASSWORD` | `grydfynd_user` / *(required)* | Database credentials |
| `JWT_SECRET` | *(required, >= 32 bytes)* | HMAC signing secret for JWTs |
| `COOKIE_SECURE` | `false` (`true` in HTTPS prod) | Secure flag on refresh-token cookies |
| `COOKIE_SAME_SITE` | `Lax` (`None` for cross-origin HTTPS) | SameSite policy for refresh cookies |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated allowed frontend origins |
| `FRONTEND_BASE_URL` | `http://localhost:3000` | Base URL used for Cashfree `return_url` |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8080` | Backend API base URL for Next.js |
| `PAYMENT_GATEWAY_ENABLED` | `false` | Enables Cashfree HTTP calls |
| `CASHFREE_MODE` | `sandbox` | Cashfree SDK & gateway mode |
| `CASHFREE_BASE_URL` | `https://sandbox.cashfree.com/pg` | Cashfree API base URL |
| `CASHFREE_API_VERSION` | `2025-01-01` | Cashfree PG API version header |
| `CASHFREE_APP_ID` / `CASHFREE_SECRET_KEY` | *(blank)* | Cashfree Sandbox API credentials |

---

## Running Checks & Tests

```bash
# Backend full build & integration tests (requires running PostgreSQL 16 + PostGIS)
mvn -f backend/pom.xml clean package

# Frontend checks
npm --prefix frontend run type-check
npm --prefix frontend run lint
npm --prefix frontend run build
```

---

## Additional Guides

- [DEPLOYMENT.md](DEPLOYMENT.md) — Docker build & production deployment checklist
- [PAYMENT_SETUP.md](PAYMENT_SETUP.md) — Cashfree Sandbox configuration & return/webhook URLs
- [SECURITY.md](SECURITY.md) — JWT secrets, cross-origin cookies, and production hardening
- [`docs/architecture.md`](docs/architecture.md) — System design & constraints
- [`docs/milestones.md`](docs/milestones.md) — Development roadmap
