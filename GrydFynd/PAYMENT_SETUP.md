# GrydFynd — Cashfree Payments Setup (Sandbox Mode)

GrydFynd uses **Cashfree Payment Gateway (API `2025-01-01`)** with **Cashfree JS SDK v3** (`https://sdk.cashfree.com/js/v3/cashfree.js`).

> **Current Mode:** Configured for **Sandbox / Test Mode** (`CASHFREE_MODE=sandbox`, `CASHFREE_BASE_URL=https://sandbox.cashfree.com/pg`). Do not enable production mode until you have live Cashfree merchant credentials and explicit approval.
>
> **Demo Mode (No Cashfree Keys Required):** When `SPRING_PROFILES_ACTIVE=dev` and `PAYMENT_GATEWAY_ENABLED=false`, setting `PAYMENT_SIMULATED_ENABLED=true` enables GrydFynd's interactive demo checkout (`SimulatedPaymentGateway`) for holds, payment capture/failure/retry, PDF receipts, and refunds without requiring Cashfree merchant KYC.

---

## 1. Obtain Cashfree Sandbox Credentials

1. Sign in to the [Cashfree Merchant Dashboard](https://merchant.cashfree.com/) and switch the top toggle to **Test / Sandbox**.
2. Go to **Developers → Payment Gateway → API Keys**.
3. Copy your **App ID** (`CASHFREE_APP_ID`) and **Secret Key** (`CASHFREE_SECRET_KEY`).

---

## 2. Configure Backend Environment Variables

In your local `.env` (or deployment platform environment):

```env
PAYMENT_GATEWAY_ENABLED=true
PAYMENT_SIMULATED_ENABLED=false
PAYMENT_PRODUCTION_REFUND_ENABLED=true

CASHFREE_MODE=sandbox
CASHFREE_BASE_URL=https://sandbox.cashfree.com/pg
CASHFREE_API_VERSION=2025-01-01
CASHFREE_APP_ID=your_sandbox_app_id
CASHFREE_SECRET_KEY=your_sandbox_secret_key
# Optional: leave blank to use CASHFREE_SECRET_KEY (Cashfree's default webhook signing key)
CASHFREE_WEBHOOK_SECRET=

FRONTEND_BASE_URL=http://localhost:3000
```

---

## 3. Payment Lifecycle Endpoints

- **Gateway config:** `GET /api/v1/payments/config` (returns `mode: "CASHFREE"`, `checkoutKey: "sandbox"`)
- **Create order:** `POST /api/v1/payments/orders` (requires `Idempotency-Key` header; calls Cashfree `POST /orders` and returns `gatewayOrderId` + `paymentSessionId`)
- **Frontend checkout:** Opens `Cashfree({ mode: "sandbox" }).checkout({ paymentSessionId, redirectTarget: "_self" })`
- **Return & verification:** Cashfree redirects to `{FRONTEND_BASE_URL}/checkout/{bookingId}/result?order_id={order_id}`; frontend calls `POST /api/v1/payments/verify`, which queries Cashfree `GET /orders/{order_id}/payments` server-side.
- **Webhook receiver:** `POST /api/v1/webhooks/cashfree` (verifies `x-webhook-signature` and `x-webhook-timestamp` via Base64 HMAC-SHA256 on raw request body).
- **Refunds:** `CashfreePaymentGateway` calls `POST /orders/{order_id}/refunds`, `GET /orders/{order_id}/refunds/{refund_id}`, and `GET /orders/{order_id}/refunds`.

---

## 4. Local Webhook Testing (Optional via ngrok/cloudflared)

Cashfree webhooks require a publicly reachable HTTPS URL:
1. Run a tunnel to backend port `8080` (e.g. `ngrok http 8080`).
2. In Cashfree Sandbox Dashboard → **Developers → Webhooks**, set URL to:
   `https://<your-tunnel-domain>/api/v1/webhooks/cashfree`
   with API version `2025-01-01`.
3. Note: Even without external webhooks during local testing, redirecting back to `/checkout/{bookingId}/result?order_id=...` triggers server-side verification via `GET /orders/{order_id}/payments`.

---

## 5. Official Cashfree Sandbox Test Methods

- **Test UPI VPAs:**
  - `testsuccess@gocash` → Simulates **SUCCESS**
  - `testfailure@gocash` → Simulates **FAILED**
  - `testinsufficientfunds@gocash` → Simulates **FAILED** (insufficient funds)
- **Test Cards:**
  - Visa Debit: `4706131211212123` | Expiry: `03/2028` | CVV: `123` | OTP: `111000`
  - Visa Credit: `4576238912771450` | Expiry: `03/2028` | CVV: `123` | OTP: `111000`
  - Mastercard Debit: `5409162669381034` | Expiry: `03/2028` | CVV: `123` | OTP: `111000`
  - RuPay Debit: `6074825972083818` | Expiry: `03/2028` | CVV: `123` | OTP: `111000`

---

## 6. Moving from Sandbox to Production (Only When Authorized)

1. Complete Cashfree merchant KYC and generate **Production** API keys.
2. Update `CASHFREE_MODE=production` and `CASHFREE_BASE_URL=https://api.cashfree.com/pg`.
3. Set `CASHFREE_APP_ID` and `CASHFREE_SECRET_KEY` to production keys in your hosting provider's secret manager.
4. Register the production webhook URL `https://<prod-backend-domain>/api/v1/webhooks/cashfree` (`2025-01-01`).
