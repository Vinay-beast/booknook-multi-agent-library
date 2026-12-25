ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout_key uuid,
    ADD COLUMN IF NOT EXISTS reconcile_after timestamptz,
    ADD COLUMN IF NOT EXISTS review_requested_at timestamptz,
    ADD COLUMN IF NOT EXISTS notify_at timestamptz,
    ADD COLUMN IF NOT EXISTS review_requested_at timestamptz,
    ADD COLUMN IF NOT EXISTS notify_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN IF NOT EXISTS index_status text,
    ADD COLUMN IF NOT EXISTS index_attempts integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS index_after timestamptz;
CREATE INDEX IF NOT EXISTS pending_emails ON orders(notify_at) WHERE notify_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS pending_indexes ON books(index_after) WHERE index_after IS NOT NULL;
CREATE INDEX IF NOT EXISTS unpaid_orders ON orders(created_at) WHERE payment_status IN ('pending','failed');
CREATE INDEX IF NOT EXISTS recent_books ON books(created_at DESC, id);
CREATE UNIQUE INDEX IF NOT EXISTS checkout_attempt ON orders(user_id,checkout_key) WHERE checkout_key IS NOT NULL;
