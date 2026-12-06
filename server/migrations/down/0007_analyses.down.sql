-- Emergency only, run by hand (see docs/database-migrations.md). Afterwards:
-- DELETE FROM schema_migrations WHERE name = '0007_analyses.sql';
-- This deletes every saved fit analysis.

DROP TABLE IF EXISTS analyses;
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_id_user_id_key;
ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_id_user_id_key;
