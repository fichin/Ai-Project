-- Emergency only, run by hand (see docs/database-migrations.md). Afterwards:
-- DELETE FROM schema_migrations WHERE name = '0005_applications.sql';
-- This deletes every job posting, application and event. Take a backup first.

DROP TABLE IF EXISTS application_events;
DROP FUNCTION IF EXISTS application_events_append_only();
DROP TABLE IF EXISTS applications;
DROP TABLE IF EXISTS job_postings;
