-- Emergency only, run by hand (see docs/database-migrations.md). Afterwards:
-- DELETE FROM schema_migrations WHERE name = '0008_helper_runs.sql';
-- This deletes every saved helper run. Run it before 0007's down file:
-- helper_runs depends on the UNIQUE constraints 0007 added.

DROP TABLE IF EXISTS helper_runs;
