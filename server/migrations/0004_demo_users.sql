-- One temporary account per demo visitor, instead of a shared demo login.
-- Only adds columns, so the code that is live today keeps working while this
-- is applied: existing rows become ordinary users that never expire.
ALTER TABLE users ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN expires_at timestamptz;

-- The cleanup job deletes expired demo users. This rule lives in the database,
-- not only in the code, so no bug can ever put a real account on that list.
-- Both directions: a demo user always expires, a real user never does.
ALTER TABLE users ADD CONSTRAINT users_demo_expiry CHECK (is_demo = (expires_at IS NOT NULL));

-- Partial: only demo rows are in it, so it stays tiny however many real users sign up.
CREATE INDEX idx_users_demo_expires_at ON users (expires_at) WHERE is_demo;
