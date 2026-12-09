# Runbook: live demo is down

The daily [Keepalive workflow](../.github/workflows/keepalive.yml) runs
`server/scripts/checkHealth.js` against the live demo. When the check fails, it
opens a GitHub issue labelled `outage`, or comments on the one already open.
The first green run after that closes the issue.

Changing the database schema has its own guide: [database-migrations.md](database-migrations.md).
Problems with "Try the demo" or the hourly cleanup: see [Demo sandbox](#demo-sandbox).

## First check (1 minute)

Open these two URLs in a browser. The first request after idle can take
about 50 seconds while Render wakes up.

| URL | Healthy response |
|---|---|
| `https://ai-project-phi-sand.vercel.app/api/health` | `{"status":"ok", ...}` |
| `https://ai-project-phi-sand.vercel.app/api/health/db` | `{"status":"ok"}` |

- `/api/health` fails: see [backend_down](#backend_down).
- `/api/health` is ok but `/api/health/db` returns 503: see [db_down](#db_down).
- Both are ok but users see errors: see
  [Find an error](#find-an-error-sentry-then-the-logs).

## backend_down

The Express API on Render is not answering.

1. **Render dashboard → the API service → Events and Logs.** Look for a failed
   deploy, a crash on start (often a missing environment variable) or a
   suspended free-tier service.
2. If the latest deploy failed, fix the cause and redeploy. If it crashed after
   a good deploy, restart it and read the first error in the logs.
3. If Render looks healthy, check that the `/api/*` rewrite in `vercel.json`
   still points to the right Render URL.

## db_down

The API is up but `SELECT 1` against Postgres fails.

1. **Supabase dashboard → the project.** If it shows **Paused**, click
   **Restore project** and wait a few minutes. Free projects pause after a
   period of inactivity. Pinging did not prevent this in November 2026.
2. Render logs show `[health/db] database check failed:` followed by the real
   error. Typical errors:
   - `tenant/user postgres.<ref> not found`: the pooler no longer knows the
     project. It is paused or deleted, so see step 1.
   - `password authentication failed`: the database password changed. Update
     `DATABASE_URL` on Render.
   - `ENOTFOUND <ref>.supabase.co`: the project's hostname is gone, which
     also means paused or deleted.
3. If the project is not paused, check the [Supabase status page](https://status.supabase.com).

Never paste connection strings or keys into issues, chats or commits.

## Find an error: Sentry, then the logs

The site is up, but something failed. Sentry tells you *that* it failed; the
logs on Render tell you *what led up to it*. The request id joins the two.

1. **Sentry → Issues → open the issue.** Read the error and stack trace. In
   **Tags**, note:
   - `request_id`: the bridge to the logs.
   - `release`: the git commit that was running. `git show <release>` shows
     the exact code.
   - `status`: 500 means a bug in our code; 502 means the AI provider failed.

   Sentry events never contain the request body, cookies, headers or email
   addresses (see `server/src/lib/sentry.js`). That's on purpose; the logs
   fill in the rest.
2. **Render dashboard → the API service → Logs.** Paste the `request_id` into
   the search box. You get every line from that one request: the error with
   its stack (`"msg":"unhandled error"`), anything the services logged on the
   way, and the request line itself (method, path, status, `duration_ms`).
   Look soon: Render keeps only a limited log history.
3. **A user reports a failure and there is no Sentry issue?** Every response
   carries an `X-Request-Id` header. Ask for it (browser DevTools → Network →
   the failed request → Response Headers), then search the logs as in step 2.
   4xx answers are never sent to Sentry; they show up in the logs as `warn`.
4. **Reproduce locally:** `git checkout <release>`, start `npm run db:dev`
   and `npm run dev`, and repeat the request.

**No events at all?** On Render, the first log lines after a deploy should
include `Sentry error tracking on` with the environment and release. If it's
missing, `SENTRY_DSN` isn't set on the service. Locally, put a DSN in
`server/.env`, run `npm run dev` and open
`http://localhost:4000/api/dev/sentry-test`: it throws on purpose and the
event arrives in Sentry with environment `development`. That route doesn't
exist in production (`app.js` mounts dev routes only outside production;
`server/test/devRoutes.test.js` checks it).

**Need more detail?** Set `LOG_LEVEL=debug` on Render for a while (this also
shows the health checks), then remove it again.

## Demo sandbox

"Try the demo" (`POST /api/demo`) gives each visitor a private account with
sample data that expires after 24 hours. The hourly
[cleanup workflow](../.github/workflows/cleanup-demo.yml) deletes expired
accounts by calling `POST /api/internal/cleanup-demo` with the
`X-Cleanup-Secret` header.

**"Clean up demo accounts" run is red.** Open the run log:

- `The CLEANUP_SECRET Actions secret is not set`: add it under GitHub →
  Settings → Secrets and variables → Actions.
- `curl: (22) ... 401`: the secret in GitHub differs from `CLEANUP_SECRET` on
  Render (or Render has none). Set the same value in both, then run the
  workflow by hand (Actions → Clean up demo accounts → **Run workflow**).
- `curl: (22) ... 5xx` or a timeout: the backend or database is down; start at
  [First check](#first-check-1-minute). A 5xx is also in Sentry.

Expired accounts can't sign in even before they are deleted, so a red run
costs only database space until it is fixed.

**Visitors see "The demo is full right now".** 50 demo accounts are live at
once (`MAX_LIVE_DEMO_USERS`). Check in the Supabase SQL editor (read only):

```sql
SELECT count(*) AS live, min(expires_at) AS next_slot_frees_at
FROM users
WHERE is_demo AND expires_at > now();
```

If `live` is far below 50, the cap isn't the cause; look in the logs for the
`POST /api/demo` requests. If it really is full, wait for `next_slot_frees_at`
or raise `MAX_LIVE_DEMO_USERS` on Render for a while.

**Visitors see "Too many demo accounts from this network".** 5 per IP per hour
(`DEMO_RATE_LIMIT_MAX`). The counts live in memory, so a Render restart (every
deploy) resets them; a later PR keeps them in Redis.

### Checklist for deploying the demo sandbox (PR 8)

Before merging:

1. Generate a secret:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
2. Set it as `CLEANUP_SECRET` on **Render** (the API service → Environment)
   and in **GitHub** → Settings → Secrets and variables → Actions. GitHub runs
   the cleanup from `main` every hour as soon as it is merged, so a missing
   secret means a red run every hour.

After merging:

1. Wait until **both** Vercel and Render show the new deploy: the button
   calls `POST /api/demo`, which is a 404 until Render runs the new backend.
2. On the live site, click **Try the demo** once: you should land on the
   dashboard with sample data and the countdown banner.
3. Actions → Clean up demo accounts → **Run workflow**; the log should end
   with `{"deleted":0}` (or a higher number).

Later, in a separate PR: delete the old shared `demo@example.com` account and
everything it owns, and remove `DEMO_EMAIL`.

## CV uploads (Supabase Storage)

Uploaded CVs (PDFs) live in a **private** Supabase Storage bucket, `cvs`; the
`documents` table holds where each file is and its extracted text. The browser
never gets a permanent link: a download is a redirect to a link that works for
60 seconds. Locally, files go to `server/data/uploads` instead (no Supabase
needed).

**Uploads answer "CV uploads aren't set up on this server yet" (503).** Render
is missing `STORAGE_DRIVER=supabase` or one of `SUPABASE_URL` /
`SUPABASE_SERVICE_ROLE_KEY`. On purpose, the server then refuses uploads
instead of writing to Render's disk, which is wiped on every deploy.

**Uploads fail with a 500.** Sentry shows `Storage upload failed (…)`:

- `(401)` or `(403)`: the key is wrong, or not a service role key. Use the
  `service_role` key (Supabase → Project Settings → API keys; on newer
  projects it is under *Legacy API keys*). The driver sends it as
  `Authorization: Bearer …` and `apikey: …`; the new `sb_secret_…` keys
  have not been tested with this driver yet.
- `(404)` with "Bucket not found": the bucket doesn't exist or its name
  differs from `SUPABASE_STORAGE_BUCKET` (default `cvs`).
- `(413)` or `(415)`: the bucket's own limits refused the file. They should
  match the app's: 5 MB, `application/pdf` only.

**Sentry: "stored file not removed after its document was deleted" (or "…
after its document insert failed").** A PDF is left in the bucket with no row
pointing at it. The event has its `storageKey` (`users/<id>/<uuid>.pdf`):
Supabase → Storage → `cvs` → that folder → delete the file. Nobody can reach
it from the app, but it is someone's personal data, so don't leave it.

**Never** put `SUPABASE_SERVICE_ROLE_KEY` on Vercel or in the frontend: it
bypasses every Supabase access rule.

### Checklist for deploying CV uploads (PR 11)

Before merging:

1. Supabase → Storage → **New bucket**: name `cvs`, **Public bucket off**.
   In its settings, limit the file size to **5 MB** and the allowed MIME types
   to **`application/pdf`** (a second guard behind the app's own checks).
2. Render (the API service → Environment): `STORAGE_DRIVER=supabase`,
   `SUPABASE_URL` (Project Settings → API → Project URL) and
   `SUPABASE_SERVICE_ROLE_KEY`. `SUPABASE_STORAGE_BUCKET` only if the bucket
   isn't called `cvs`.
3. Apply migration 0006 (`docs/database-migrations.md`, "Applying a new
   migration to production"): backup first, `--check`, `--dry-run`, `--yes`,
   `--check`.

After merging:

1. With a **real** account (demo accounts can't upload), open **My CV** and
   upload a small PDF: the text should appear below the list.
2. **Download PDF**, then delete it; in Supabase → Storage → `cvs` the file
   should be gone too.
3. Try the demo: My CV shows the text-only sample CV and no upload box.

## CV fit check (Groq)

The fit check (application page → **Check my fit**) always calls Groq with
`GROQ_API_KEY`, whatever the chat uses. The model is `ANALYSIS_MODEL`
(default `openai/gpt-oss-120b`); it must support strict structured outputs
(Groq's docs: Structured Outputs). Every check is saved in `analyses`,
succeeded or failed, with its model, tokens, time and cost.

**"AI analysis isn't set up on this server yet" (503).** `GROQ_API_KEY` is
missing on Render. On purpose, production then refuses instead of using the
offline mock model, which would save fake keyword reports as real ones. Add
the key (Render → API service → Environment) and redeploy.

**"AI is busy, try again in a minute."** Groq answered 429: the free tier's
per-minute limits (about 30 requests and 8,000 tokens a minute, shared with
the chat, which runs on Groq too). The check is saved as failed with no tokens,
so it uses up neither the user's daily checks nor the site budget. Nothing
to fix unless it happens all day; then see how many checks run (below) or
lower the caps.

**"The AI service didn't answer. Try again later."** Groq was unreachable
or answered another error. The server log has the details: search for
`fit analysis: AI call failed` (its `err` field has Groq's status and
message, never the key).

**"The AI's answer didn't pass our checks, even on a second try."** The
model's answer was refused twice: invalid JSON, cut off at the token limit,
inconsistent lists or a quote that isn't in the CV. The log line
`fit analysis: answer rejected` lists the reasons for each attempt. Now and
then is expected; often means the prompt or the model needs work (a new
prompt is a new file and a new `PROMPT_VERSION`).

**Daily caps.** 10 checks per user and 2 per demo account per 24 hours,
counting only checks that reached the model; a 5-a-minute limiter per user;
and the site-wide `MAX_AI_CALLS_PER_DAY`, shared with the chat.

**Cost and usage per check** (Supabase → SQL editor, read-only):

```sql
SELECT date_trunc('day', created_at) AS day, model, status, count(*),
       sum(input_tokens) AS input_tokens, sum(output_tokens) AS output_tokens,
       round(avg(latency_ms)) AS avg_ms, sum(cost_usd) AS cost_usd
FROM analyses
WHERE created_at > now() - interval '7 days'
GROUP BY 1, 2, 3 ORDER BY 1 DESC, 2, 3;
```

`cost_usd` is 0 on Groq's free tier; a paid model gets its prices in
`server/src/services/analysis/pricing.js`.

### Checklist for deploying the fit check (PR 12)

Before merging:

1. Render (API service → Environment): check that **`GROQ_API_KEY`** is set.
   Without it the fit check answers 503 (see above).
2. Done on 2026-12-06: `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` were
   removed from Render, so the chat runs on Groq too (with `GROQ_MODEL`).
   Setting `ANTHROPIC_API_KEY` again would move the chat back to paid
   Anthropic; the fit check uses Groq either way.
3. Optional: `ANALYSIS_MODEL`, `MAX_ANALYSES_PER_USER_PER_DAY` (10),
   `DEMO_MAX_ANALYSES_PER_USER_PER_DAY` (2), `ANALYSIS_RATE_LIMIT_MAX` (5)
   and `ANALYSIS_RATE_LIMIT_WINDOW_MINUTES` (1). The defaults are the agreed
   numbers; set them only to change them.
4. Apply migration 0007 (`docs/database-migrations.md`, "Applying a new
   migration to production"): backup first, `--check`, `--dry-run`, `--yes`,
   `--check`. It only adds the `analyses` table and two UNIQUE constraints,
   so the live code keeps working.

After merging:

1. With a real account: open an application from the board, paste and save
   a job ad, run **Check my fit** with a CV. A report should appear in
   10–30 seconds.
2. Run the SQL above: one row, `succeeded`, with tokens and a time.
3. Try the demo: the Northwind Labs application shows the sample report.

## AI helpers (Groq)

The CV tailor, the cover letter writer and the interview coach (application
page → **AI helpers**) use the fit check's setup: Groq with `GROQ_API_KEY`, the model
`ANALYSIS_MODEL`, strict structured outputs, the same messages. Every run is
saved in `helper_runs`, succeeded or failed, with its helper, model, prompt
version, tokens, time and cost.

**The same four messages as the fit check** (503 not set up, "AI is busy",
"didn't answer", "didn't pass our checks"): see above. In the logs, search
for `cv tailor:`, `cover letter:` or `interview prep:` instead of
`fit analysis:`. A refused answer lists its reasons, for example `Bullet 2
quotes something that is not in the CV.`, `Paragraph 3 has a number its
quotes don't contain: 400.` or `Question 2 quotes something that is not in
the job ad.`

**Where users see it.** Each application's page has the helpers; the **AI
helpers** page (`/agents`, the URL of the old Agents page) shows today's usage
and the recent runs from `GET /api/helper-runs`, and the dashboard counts them.

**Daily caps.** 10 runs per user and 2 per demo account per 24 hours, all
helpers together and apart from the fit check's; the fit check's 5-a-minute
speed limit, counted separately; and the site-wide `MAX_AI_CALLS_PER_DAY`,
shared with the chat and the fit check.

**Usage per helper** (Supabase → SQL editor, read-only):

```sql
SELECT date_trunc('day', created_at) AS day, helper, model, status, count(*),
       sum(input_tokens) AS input_tokens, sum(output_tokens) AS output_tokens,
       round(avg(latency_ms)) AS avg_ms
FROM helper_runs
WHERE created_at > now() - interval '7 days'
GROUP BY 1, 2, 3, 4 ORDER BY 1 DESC, 2, 3, 4;
```

### Checklist for deploying the AI helpers (PR 13a)

Before merging:

1. Render (API service → Environment): `GROQ_API_KEY` is already set for
   the fit check; nothing new is needed.
2. Optional: `MAX_HELPER_RUNS_PER_USER_PER_DAY` (10) and
   `DEMO_MAX_HELPER_RUNS_PER_USER_PER_DAY` (2). The defaults are the agreed
   numbers; set them only to change them.
3. Apply migration 0008 (`docs/database-migrations.md`, "Applying a new
   migration to production"): backup first, `--check`, `--dry-run`, `--yes`,
   `--check`. It only adds the `helper_runs` table, so the live code keeps
   working. It must come **before** the merge: the new code reads
   `helper_runs` in the site-wide AI budget and the demo seed, so without it
   the chat, the fit check and "Try the demo" all answer 500.

After merging:

1. Let Render deploy the merge.
2. With a real account: open an application with a job ad, choose a CV,
   click **Tailor my CV bullets**, then **Draft a cover letter**. Each draft
   should appear in 10–30 seconds, every line with its CV quotes.
3. Run the SQL above: two rows, `succeeded`, with tokens and a time.
4. Try the demo: the Northwind Labs application shows both sample drafts,
   not marked out of date.

### Checklist for deploying the interview coach and the AI helpers page (PR 13b)

No migration and no new environment variables: 0008 already allows
`interview_coach`, and the caps are the same.

Before merging: nothing. The `agents` table stays; nothing reads or writes
it any more, and a later migration drops it after a backup.

After merging:

1. Let Vercel and Render deploy the merge. For the few minutes when one is
   live and the other isn't yet, the AI helpers page can show an error with
   **Retry**, and the dashboard shows "0 of 0 used today". Both fix
   themselves once both deploys finish.
2. With a real account: open an application with a job ad, click
   **Prepare for the interview**. 3–5 questions should appear in 10–30
   seconds, each with its job ad quote, and every answer point with its CV
   quotes.
3. Open **AI helpers** in the sidebar: today's usage and the run you just
   made, linking back to the application. The dashboard shows the same run.
4. Run the usage SQL above: an `interview_coach` row, `succeeded`, with
   tokens and a time.
5. Try the demo: Northwind Labs shows all three samples, none marked out of
   date, and the demo's dashboard and AI helpers page show them.

## After the fix

1. Confirm that both URLs from the first check return ok.
2. Actions → Keepalive → **Run workflow**. The green run closes the outage issue.
3. Click **Try the demo** on the login page to confirm the app works end to end.

## Incident log

| Date | Status | Cause | Fix | Time to detect |
|---|---|---|---|---|
| 2026-11-10 to 2026-11-23 | db_down | Supabase free project paused despite pings every 3 days | Restored in the Supabase dashboard | about 13 days (the failing keepalive alerted nobody) |
