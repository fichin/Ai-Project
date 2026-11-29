-- Emergency only, run by hand (see docs/database-migrations.md). Afterwards:
-- DELETE FROM schema_migrations WHERE name = '0004_demo_users.sql';

-- Demo users first, with all their data (every table cascades on user_id).
-- Without is_demo they would turn into permanent accounts that look real.
DELETE FROM users WHERE is_demo;

DROP INDEX IF EXISTS idx_users_demo_expires_at;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_demo_expiry;
ALTER TABLE users DROP COLUMN IF EXISTS expires_at;
ALTER TABLE users DROP COLUMN IF EXISTS is_demo;
