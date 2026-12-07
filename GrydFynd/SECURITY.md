# GrydFynd — Security Guidelines

## 1. Secrets & Credentials Handling

Never commit `.env`, `.env.local`, API keys, database passwords, or JWT signing keys to Git.

- `.gitignore` excludes `.env`, `.env.local`, `.env.*.local`, `target/`, `node_modules/`, `.next/`, and `*.log`.
- Use `.env.example` as a template containing placeholders only.
- **Cashfree Secrets:** `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, and `CASHFREE_WEBHOOK_SECRET` are **backend-only** variables. They must never be prefixed with `NEXT_PUBLIC_`, included in frontend bundles, returned in API responses, or logged.
- **JWT Secret:** `JWT_SECRET` (bound to `grydfynd.security.jwt.secret`) must be at least 32 bytes (256 bits). Under `prod` profile, `JwtService` refuses to start if `JWT_SECRET` is missing, shorter than 32 bytes, or matches a placeholder string.

## 2. Authentication & Cross-Origin Cookie Security

- Access tokens are kept in browser memory (`frontend/src/lib/api/client.ts`), while refresh tokens use rotated `HttpOnly` cookies (`Path=/api/v1/auth`).
- Under `prod` profile, `AuthService` requires `COOKIE_SECURE=true`.
- When deploying frontend and backend on separate domains over HTTPS, set `COOKIE_SECURE=true` and `COOKIE_SAME_SITE=None` so session refresh succeeds after external redirects (such as Cashfree Checkout returning to `/checkout/{bookingId}/result`).

## 3. Payment & Webhook Verification

- **Server-side authority:** Frontend redirects (`return_url`) and client callbacks are never treated as proof of payment. `PaymentVerificationService` always queries Cashfree `GET /orders/{order_id}/payments` using backend credentials and validates order association, status, amount, and currency before confirming a booking.
- **Amount integrity:** Payable amounts are calculated strictly from backend `booking_details.price_snapshot_paise` minus recorded payments—never from client requests.
- **Webhook signature verification:** `WebhookController` (`POST /api/v1/webhooks/cashfree`) verifies `x-webhook-signature` against `Base64(HMAC-SHA256(x-webhook-timestamp + exactRawBody, secret))` in constant time (`MessageDigest.isEqual`). Unverified webhooks return `401 Unauthorized` and are never persisted or processed.
- **PII minimization:** `WebhookProcessingService` strips customer email, phone, name, UPI VPAs, and card details before persisting `webhook_events.sanitized_payload`.
- **Production profile isolation:** `SimulatedPaymentGateway` and `SimulatedGatewayController` are annotated `@Profile({"dev", "test"})` and `PaymentProperties` rejects `PAYMENT_SIMULATED_ENABLED=true` under `prod` profile.

## 4. Actuator & Logging Hardening

- `application-prod.yml` disables `spring.jpa.show-sql`, disables Hibernate parameter bind logging, restricts `/actuator/health` details (`when_authorized`), and disables `/actuator/info` environment exposure (`management.info.env.enabled: false`).
