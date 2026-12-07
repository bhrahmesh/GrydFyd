# GrydFynd — Deployment Guide (Cashfree Sandbox)

This guide covers deploying GrydFynd (Spring Boot 3 / Java 21 backend, Next.js 14 frontend, and PostgreSQL 16 + PostGIS database) with Cashfree Payments in **Sandbox mode**.

---

## 1. Database Provisioning (PostgreSQL 16 + PostGIS)

GrydFynd uses **Flyway** (`backend/src/main/resources/db/migration/V1` through `V14`) as the single schema authority (`spring.jpa.hibernate.ddl-auto: none`).

### Required PostgreSQL Extensions
Your PostgreSQL instance **must** support and allow creating:
- `uuid-ossp` (`V1`)
- `pgcrypto` (`V1`)
- `btree_gist` (`V1` — required for exclusion constraints on overlapping slot reservations)
- `postgis` (`V6` — required for venue geospatial discovery)
- `pg_trgm` (`V6` — required for fuzzy venue search)

> **Docker Note:** Standard `postgres:16-alpine` does **not** include PostGIS. `infrastructure/docker-compose.yml` uses `postgis/postgis:16-3.4-alpine`. On managed cloud databases (Neon, Supabase, AWS RDS, Render PostgreSQL, Railway), verify PostGIS is enabled/available for your plan.

### Database Environment Variables
Set on the backend service:
- `DB_HOST`
- `DB_PORT` (default `5432`)
- `DB_NAME` (e.g. `grydfynd`)
- `DB_USERNAME`
- `DB_PASSWORD`

### Safe Migration Execution
Flyway runs automatically on backend startup (`spring.flyway.validate-on-migrate: true`, `baseline-on-migrate: false`). Never run `ddl-auto=update` or alter `V1`–`V14` files after migration.

---

## 2. Backend Deployment (Spring Boot 3, Java 21)

### Build & Start Commands
- **Native / PaaS:**
  ```bash
  cd backend
  mvn clean package -DskipTests
  java -jar target/grydfynd-backend-0.0.1-SNAPSHOT.jar
  ```
- **Docker:** Use `backend/Dockerfile` (`eclipse-temurin:21-jre-alpine`, exposes `8080`).

### Required Backend Environment Variables

| Variable | Recommended Value in Deployment | Notes |
|---|---|---|
| `SPRING_PROFILES_ACTIVE` | `prod` | Activates `application-prod.yml`; disables SQL bind logging and simulated gateway. |
| `SERVER_PORT` | `8080` (or platform `$PORT`) | Backend binds `SERVER_PORT`, falling back to `PORT` then `8080`. |
| `DB_HOST` | `<postgres-host>` | PostgreSQL host. |
| `DB_PORT` | `5432` | PostgreSQL port. |
| `DB_NAME` | `grydfynd` | Database name. |
| `DB_USERNAME` | `<db-user>` | Database user with schema privileges. |
| `DB_PASSWORD` | `<strong-db-password>` | Database password. |
| `JWT_SECRET` | `<random-64-char-hex>` | **Mandatory** (>= 32 bytes). Startup fails in `prod` if missing or placeholder. |
| `CORS_ALLOWED_ORIGINS` | `https://<your-frontend-domain>` | Exact frontend origin(s), comma-separated, no trailing slash. |
| `FRONTEND_BASE_URL` | `https://<your-frontend-domain>` | Used by Cashfree `order_meta.return_url` (`{FRONTEND_BASE_URL}/checkout/{bookingId}/result?order_id={order_id}`). |
| `COOKIE_SECURE` | `true` | **Mandatory** in `prod` (HTTPS). |
| `COOKIE_SAME_SITE` | `None` (cross-origin) or `Lax` (same-site) | Set `None` when frontend and backend are on different domains so `/api/v1/auth/refresh` works after Cashfree redirect. |
| `PAYMENT_GATEWAY_ENABLED` | `true` | Enables Cashfree integration. |
| `PAYMENT_SIMULATED_ENABLED` | `false` | Strictly forbidden when `prod` profile is active. |
| `PAYMENT_PRODUCTION_REFUND_ENABLED` | `true` (if testing refunds in `prod`) | Controls whether gateway refund API calls execute under `prod` profile. |
| `CASHFREE_MODE` | `sandbox` | Keep `sandbox` for test mode. |
| `CASHFREE_BASE_URL` | `https://sandbox.cashfree.com/pg` | Cashfree Sandbox PG API URL. |
| `CASHFREE_API_VERSION` | `2025-01-01` | Cashfree PG API version. |
| `CASHFREE_APP_ID` | `<cashfree-sandbox-app-id>` | From Cashfree Merchant Dashboard (Sandbox). |
| `CASHFREE_SECRET_KEY` | `<cashfree-sandbox-secret-key>` | From Cashfree Merchant Dashboard (Sandbox). Never expose to frontend. |
| `CASHFREE_WEBHOOK_SECRET` | *(optional)* | Leave blank to verify webhooks using `CASHFREE_SECRET_KEY`, or set explicit webhook secret. |

---

## 3. Frontend Deployment (Next.js 14)

### Build-Time Configuration
`NEXT_PUBLIC_API_BASE_URL` is embedded at build time by `frontend/next.config.js` and used by both REST (`fetch`) and WebSocket (`wss://<host>/ws`) clients.

Set `NEXT_PUBLIC_API_BASE_URL=https://<your-backend-domain>` **before** running `npm run build` (or pass `--build-arg NEXT_PUBLIC_API_BASE_URL=https://<your-backend-domain>` to `frontend/Dockerfile`).

### Build & Start Commands
- **Native / Vercel / PaaS:**
  ```bash
  cd frontend
  npm ci
  npm run build
  npm run start
  ```
- **Docker:** Use `frontend/Dockerfile` (`node:20-alpine`, exposes `3000`).

---

## 4. Cashfree Dashboard Configuration (Sandbox)

1. Log in to **Cashfree Merchant Dashboard** and switch to **Test / Sandbox** mode.
2. Under **Developers → API Keys**, copy your **App ID** (`CASHFREE_APP_ID`) and **Secret Key** (`CASHFREE_SECRET_KEY`).
3. Under **Developers → Webhooks**, configure:
   - **Webhook URL:** `https://<your-backend-domain>/api/v1/webhooks/cashfree`
   - **API Version:** `2025-01-01`
   - **Events to enable:**
     - `PAYMENT_SUCCESS_WEBHOOK`
     - `PAYMENT_FAILED_WEBHOOK`
     - `PAYMENT_USER_DROPPED_WEBHOOK`
     - `REFUND_STATUS_WEBHOOK`
4. **Do NOT switch to production/live mode** until you have registered KYC/merchant credentials, tested full sandbox lifecycle, and explicitly updated `CASHFREE_MODE=production` and `CASHFREE_BASE_URL=https://api.cashfree.com/pg`.

---

## 5. Post-Deployment Verification Checklist

1. `GET https://<backend-domain>/api/v1/health` returns `{"status":"UP","service":"grydfynd-backend"}`.
2. Log in on `https://<frontend-domain>/login`, select a venue & slot, create a hold, and reach `/checkout/<bookingId>`.
3. Click **Pay Now** → Cashfree Sandbox Checkout opens via `https://sdk.cashfree.com/js/v3/cashfree.js`.
4. Test success (`testsuccess@gocash` or Visa test card + OTP `111000`) → redirects to `/checkout/<bookingId>/result?order_id=...` → backend verifies via `GET /orders/{order_id}/payments` → booking becomes `CONFIRMED`.
5. Test failure (`testfailure@gocash`) and retry flow.
6. Confirm Cashfree Dashboard webhook deliveries return `200 OK` from `/api/v1/webhooks/cashfree`.
