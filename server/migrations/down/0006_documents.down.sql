-- Emergency only, run by hand (see docs/database-migrations.md). Afterwards:
-- DELETE FROM schema_migrations WHERE name = '0006_documents.sql';
-- This deletes every document row. The PDFs stay in the storage bucket and
-- must be removed there by hand (or kept, if the table comes back later).

DROP TABLE IF EXISTS documents;
