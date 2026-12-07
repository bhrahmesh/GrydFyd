-- ============================================================
-- V14: Cashfree Payment Session Support
-- ============================================================
-- Adds payment_session_id on payment_attempts so Cashfree JS SDK v3
-- checkout sessions can be returned idempotently and resumed cleanly
-- across page reloads without creating duplicate orders.
-- ============================================================

ALTER TABLE payment_attempts
    ADD COLUMN IF NOT EXISTS payment_session_id TEXT;

ALTER TABLE webhook_events
    ALTER COLUMN gateway_name SET DEFAULT 'CASHFREE';
