# Database migrations

The schema lives in numbered SQL files in `server/migrations/`. The database
records each file it has run in `schema_migrations` (name, checksum, time), so
`npm run migrate` only runs the new ones, in order, in one transaction.

Rules:

- Never edit a migration that has been applied anywhere. Add a new file instead.
  The runner refuses to continue if an applied file's checksum changed.
- Files in `server/migrations/down/` are hand-run emergency reverses. The runner
  never runs them.

## Commands

Run from `server/`. Every command first prints the target database.

| Command | What it does | Writes? |
|---|---|---|
| `npm run migrate` | Prints the target, then stops | No, doesn't connect |
| `npm run migrate -- --check` | Applied, pending, and schema drift | No (read-only transaction) |
| `npm run migrate -- --dry-run` | Runs pending migrations, prints row counts, rolls back | No (rolled back) |
| `npm run migrate -- --baseline --yes` | Records 0001 as applied on a database built by hand | One row in `schema_migrations` |
| `npm run migrate -- --yes` | Applies pending migrations | Yes |

The local development database (`npm run db:dev`, see
[local-development.md](local-development.md)) applies migrations by itself on
every start.

`--check` compares columns (type, nullability, default), constraints,
indexes and triggers (with a hash of each trigger's function body) with what
the applied migrations should have produced. It exits with
code 1 on drift or a history problem, so CI fails; pending migrations alone
exit 0.

Local tests run on PGlite, a newer Postgres major version than Supabase. CI
applies every migration to Postgres 17, the version Supabase runs, and runs
the integration tests there. The dry run on the real database is still what
proves a migration works on production's data.

## When `--check` reports drift

Drift means the database was changed outside the migrations, usually by hand
or by local code pointed at it. Don't baseline or migrate until it's explained.

1. Find the cause: search git history (`git log --all -S <name>`) and ask who
   changed what.
2. Decide what the repo should say:
   - If the migration that should contain the change **has been applied
     nowhere** (the case for 0001 before production is baselined), update it
     so it matches reality.
   - Otherwise, add a new migration. Applied migrations are never edited.
3. Run `--check` again until it says the schema matches.

**2026-11-26:** the first production check found `agents.persona text`, added
by hand for the unmerged `wip/agent-persona` branch (one row has a value).
0001 was updated to include it before production was baselined.

## Applying a new migration to production

Nobody else does this: Render doesn't run migrations on deploy, and CI only
runs them on a throwaway database. You run them by hand, from your machine.

**First, decide the order** (expand, then contract):

- **It only adds** (new tables, new columns with defaults, new indexes):
  apply it **before merging**. The code that's live keeps working, because it
  never reads what's new. The new code then finds everything in place. If you
  merged first, the new code would fail until the migration ran.
- **It removes or renames** something the live code still uses: split it.
  First merge code that no longer uses it, then remove it in a later PR's
  migration. Never both at once.

**Then, in one PowerShell window, from a checkout of the PR's branch** (the
only place the new file exists yet):

1. Connect, for this window only. Supabase → **Connect** → **Session pooler**
   (port 5432), with the password filled in (URL-encoded):

   ```powershell
   $env:DATABASE_URL = "postgresql://postgres.<ref>:<password>@<host>:5432/postgres"
   ```

2. Back up. The file holds real user data: keep it private, never commit it,
   delete it after a week.

   ```powershell
   pg_dump $env:DATABASE_URL --schema=public --format=custom --file=backup-before-<pr>.dump
   pg_restore --list backup-before-<pr>.dump | Select-Object -First 20
   ```

3. Check (read-only): `cd server`, then `npm run migrate -- --check`.
   Expected: the new file under `Pending:`, and `Schema matches <the newest
   applied file>.` If the schema differs, stop and read "When `--check`
   reports drift" above.
4. Dry run (rolled back): `npm run migrate -- --dry-run`. Expected:
   `Would apply: <the new file>`, and no table marked `CHANGED` unless the
   migration is meant to change rows.
5. Apply: `npm run migrate -- --yes`. Expected: `Applied: <the new file>`.
6. Verify: `npm run migrate -- --check`. Expected: `Pending: none` and
   `Schema matches <the new file>.` Then open
   `https://ai-project-phi-sand.vercel.app/api/health/db` (`{"status":"ok"}`)
   and log in once.
7. `Remove-Item Env:DATABASE_URL`, or close the window.

After step 5 the file is applied: don't edit it, even during review. A change
goes into a new migration. If the app breaks, see "Rolling back" below.

## One-time: move production onto migrations (PR 5)

Production was built by hand from `0001_baseline.sql` and stores timestamps as
TEXT. These steps baseline it, then run `0002` (TEXT to timestamptz) and `0003`
(drop the unused `dev_outbox_emails` table). Do them in one sitting, when nobody
is using the demo.

### 0. Prepare (no changes)

1. Supabase dashboard → **Connect** → copy the **Session pooler** connection
   string (port 5432) and fill in the database password. If the password has
   characters like `@`, `#` or `/`, URL-encode them.
2. Supabase **SQL editor**: run `SELECT version();` and note the major version
   (for example 15 or 17).
3. Install the PostgreSQL command-line tools with **the same or a newer major
   version**, for example from <https://www.postgresql.org/download/windows/>
   (in the installer, "Command Line Tools" is enough). Check with
   `pg_dump --version`.
4. In a PowerShell window, set the URL **for this window only**, so
   `server/.env` stays as it is:

   ```powershell
   $env:DATABASE_URL = "postgresql://postgres.<ref>:<password>@<host>:5432/postgres"
   ```

### 1. Back up

```powershell
pg_dump $env:DATABASE_URL --schema=public --format=custom --file=backup-before-pr5.dump
pg_restore --list backup-before-pr5.dump | Select-Object -First 20
```

The list should show the tables (`users`, `messages`, ...). The file holds real
user data (emails, password hashes): keep it private, never commit it, and
delete it once production has run fine for a week.

### 2. Check (read-only)

```powershell
cd server
npm run migrate -- --check
```

Expected:

```
Applied: none (not tracked yet)
Pending: 0001_baseline.sql, 0002_timestamptz.sql, 0003_drop_dev_outbox_emails.sql
Schema matches 0001_baseline.sql.
```

If it says the schema differs, **stop**. Production doesn't match the repo, and
the differences it lists need their own fix first.

### 3. Baseline

```powershell
npm run migrate -- --baseline --yes
```

Expected: `Recorded 0001_baseline.sql as applied (nothing else changed).`

### 4. Dry run

```powershell
npm run migrate -- --dry-run
```

Expected: `Dry run, rolled back. Would apply: 0002_timestamptz.sql, 0003_drop_dev_outbox_emails.sql`,
then one line per table with the same count before and after, and
`dev_outbox_emails: 0 -> dropped`. Nothing should say `CHANGED`.

If it fails (for example a timestamp value that can't be read), nothing was
changed. Copy the error and fix the data before going on.

The dry run locks the tables for its duration (a second or two with the demo's
data), so the app waits briefly while it runs.

### 5. Deploy, then migrate right away

Old code writes TEXT and new code expects timestamptz, so the two must switch
close together. Logins and the chat may fail for the minute in between.

1. Merge the PR. Vercel deploys the frontend; it reads both timestamp formats.
2. Render dashboard → the API service: wait until the new deploy is **Live**
   (trigger a manual deploy if auto-deploy is off).
3. Immediately run:

   ```powershell
   npm run migrate -- --yes
   ```

   Expected: `Applied: 0002_timestamptz.sql, 0003_drop_dev_outbox_emails.sql`
   and unchanged row counts.

### 6. Verify

1. `npm run migrate -- --check`: `Pending: none` and
   `Schema matches 0003_drop_dev_outbox_emails.sql.`
2. `https://ai-project-phi-sand.vercel.app/api/health/db` returns `{"status":"ok"}`.
3. Log in with the demo account. Open a project: the created and updated dates
   are real dates, not "Invalid Date". The dashboard chart has bars, and the
   chat answers.
4. Close the PowerShell window, or run `Remove-Item Env:DATABASE_URL`.

## Rolling back

**A migration failed while running:** nothing to do. It ran in one transaction,
so Postgres already undid all of it.

**It succeeded, but the app is broken:** schema and code must go back together.

1. Supabase SQL editor, in one transaction, newest first, only as far back
   as the broken migration. For example, undoing only the applications:

   ```sql
   BEGIN;
   -- paste server/migrations/down/0005_applications.down.sql
   DELETE FROM schema_migrations WHERE name = '0005_applications.sql';
   COMMIT;
   ```

   Going further back, paste `0004_demo_users.down.sql`, then
   `0003_drop_dev_outbox_emails.down.sql`, then `0002_timestamptz.down.sql`,
   and delete their `schema_migrations` rows in the same transaction.

2. Render → the API service → roll back to the deploy before the PR.

What the down files lose:
- `0008`: every saved AI helper run (tailored bullets, cover letters,
  interview prep). Run it before `0007`'s: `helper_runs` depends on the
  UNIQUE constraints `0007` added.
- `0007`: every saved fit analysis.
- `0006`: every document row (the uploaded CVs' text and where each file is).
  The PDFs stay in the storage bucket; delete them there or keep them.
- `0005`: every job posting, application and status history. Real users'
  data, so take the backup first and restore it rather than lose it.
- `0004`: every demo account, with its data. They are temporary anyway, and
  without the `is_demo` column they would turn into permanent accounts.
- `0002`: timestamps go back to the old TEXT format and lose fractions of a
  second, which the old code never had anyway.

**Last resort, restore the backup.** This replaces the tables with the state
from step 1, so anything written since then is lost:

```powershell
pg_restore --clean --if-exists --no-owner --dbname=$env:DATABASE_URL backup-before-pr5.dump
```
