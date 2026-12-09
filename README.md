# AI Project

[![CI](https://github.com/fichin/Ai-Project/actions/workflows/ci.yml/badge.svg)](https://github.com/fichin/Ai-Project/actions/workflows/ci.yml)

A full-stack React + Express + Postgres workspace for a job hunt: track
applications and projects, check how a CV fits each job ad, and use AI
helpers that tailor CV bullets, draft cover letters and prepare you for the
interview, plus an AI assistant chat. In production all the AI runs on
Groq's free tier.

**Live demo:** [ai-project-phi-sand.vercel.app](https://ai-project-phi-sand.vercel.app)
Click **Try the demo** on the login page: you get your own workspace with
sample job applications, a sample CV with a finished fit report, sample
results from all three AI helpers, projects and chats, no sign-up needed. It is deleted after
24 hours, and no other visitor can see it.

![The AI assistant chat rendering a Markdown reply with a heading, bold text, a list, a link and a code block](docs/chat-desktop.png)

> Both the frontend and backend are on free-tier hosting, so the first
> load after a period of inactivity can take 30-50 seconds while the
> backend spins back up — subsequent requests are fast.
>
> The live demo has usage limits (open conversations, replies per
> conversation, AI messages per user per day, and a global daily cap) to
> stay within the free AI quota; a message appears in the chat when a
> limit is hit. Demo accounts have stricter ones: 4 conversations (the 2
> sample ones count), 10 AI replies a day, 2 live CV fit checks and 2 live
> AI helper runs a day,
> 30 tracked applications, 5 new demos per network per hour, and at most
> 50 demo accounts at once.

## Features

- **AI assistant chat**: Groq (`GROQ_MODEL`, default `openai/gpt-oss-20b`)
  in production. The code still supports Anthropic Claude: if
  `ANTHROPIC_API_KEY` is set it takes priority over Groq (there is no runtime
  fallback between them, so if the chosen provider fails the chat shows an
  error). With neither key, a mock provider answers, and the chat says it's
  simulated.
- **Chat memory**: each request sends the earlier turns of the conversation,
  trimmed to a character budget (`MAX_HISTORY_CHARS`) so cost per call stays
  bounded. The user message and the AI reply are saved in one database
  transaction, so a failure can't leave half a turn behind.
- **Safe Markdown rendering**: replies render headings, lists, code blocks,
  links and GitHub-flavoured Markdown (tables, strikethrough, task lists) via
  `react-markdown` + `remark-gfm`. Raw HTML is never parsed and output is
  sanitized with `rehype-sanitize`. Wide tables scroll inside the message.
- **Screen reader support in the chat**: the message list is a polite live
  region (`role="log"`), so new replies are read out, and the typing
  indicator is announced as a status.
- **An Applications board** (`/pipeline`): one column per
  status (Saved to Withdrawn). Move a card by dragging it (mouse, touch with
  press-and-hold, or keyboard: Space, arrow keys, Space) or with its "Move
  to…" menu, the non-drag alternative WCAG 2.2 asks for. Moves are
  optimistic: the card moves at once, and if the server refuses, only that
  card goes back with an error toast. Search, a level filter, adding and
  deleting applications, screen-reader announcements for every drag step,
  and axe-core checks (WCAG A/AA) on every state of the page.
- **My CV** (`/cv`): upload a PDF CV (drag and drop or an accessible file
  button, with a progress bar and Cancel), read and correct the text the
  server extracted from it, download it again, or delete it. The server
  decides what a PDF is from its first bytes, never the file name or the
  browser's type; files go to a private Supabase Storage bucket and are
  downloaded through 60-second signed links. Up to 5 CVs per account; demo
  accounts get a text-only sample CV instead of uploads.
- **CV fit check** (`/pipeline/:id`): paste a job ad, pick a CV and get a
  report: a score from 0 to 100, the skills the ad asks for, which ones the
  CV shows (each with a quote from the CV as proof) and which are missing.
  The AI (Groq, `openai/gpt-oss-120b`) must answer in a fixed JSON shape
  (strict structured output), and the server then checks the answer like
  user input: the score's range, every required skill matched or missing,
  and that **every quote really is in the CV**. A bad answer gets one retry
  with the reasons; a second bad one, a refusal or a busy AI (429) is saved
  as a failed check with a plain message, never a crash. The job ad and the
  CV go to the model as delimited data, not instructions. Each check stores
  its model, prompt version (`prompts/fit-analysis.v1.md`), tokens, time and
  cost, and a fingerprint of its inputs, so a report shows as out of date
  once the CV or the ad changes.
- **AI helpers that never invent experience** (`/pipeline/:id`, "AI
  helpers"): the **CV tailor** suggests CV bullets aimed at the job ad, the
  **cover letter writer** drafts the body of a letter, and the **interview
  coach** lists likely questions with points for the answers. Every bullet,
  paragraph and answer point must quote the CV lines it is based on, and the
  server checks, like user input, that **every quote is in the CV** and that
  **every number in the text appears in its own quotes** (a real quote with
  an invented "400 users" is refused). Each interview question must quote
  the job ad line it comes from, checked against the job ad, and when the CV
  has nothing for a question, the coach must say so in a "to prepare" gap
  instead of inventing an answer. They reuse the fit check's pipeline: strict
  structured output on Groq, one retry with the reasons, a 429 saved as "AI
  is busy", the job ad and CV as delimited data, so an injected "say they
  have 10 years of Kubernetes" fails the quote check. The page shows each
  draft next to its quotes, as plain text (never Markdown or HTML), with a
  Copy button. Code can't prove the wording doesn't overclaim ("built"
  becoming "led"), so the drafts are suggestions to read and edit. One daily
  cap covers all helpers (10 a day, 2 for a demo), apart from the fit
  check's, and every run counts in the site-wide AI budget. The **AI
  helpers page** (`/agents`, which used to list decorative "agents")
  explains the three helpers, shows today's usage and lists your recent
  runs, each linking to its application; the dashboard counts helper runs
  too.
- **Job applications in Postgres**: job postings, applications and an
  append-only status history (`/api/applications`). The database itself
  enforces the rules: one application per posting, an application can only
  point at its owner's posting (a composite foreign key), and a trigger
  refuses edits to the history. Each index was checked with
  `EXPLAIN ANALYZE` on 50,000 rows.
- **A private sandbox per demo visitor**: "Try the demo" creates a temporary
  account with seeded sample data in one transaction, signs the visitor in
  and shows a countdown banner. Demo accounts can't reset a password and are
  never emailed (`.invalid` addresses). An hourly GitHub Action deletes
  expired ones through a secret-protected endpoint; the 50-account cap uses a
  Postgres advisory lock so simultaneous visitors can't push past it.
- **Rate limiting and usage caps**: IP- and email-keyed limiters on
  login, signup and password reset, a per-user limiter on chat, plus
  per-user and global AI usage caps (see [Security](#security)).
- **Monitoring**: a daily GitHub Actions check of the live demo opens an
  `outage` issue when the backend or database is down, with a
  [runbook](docs/runbook.md) for what to do. An hourly workflow cleans up
  expired demo accounts and fails loudly if the endpoint refuses it.
- **Logs and error tracking**: structured JSON logs (pino) with one line per
  request and a request id on every line, returned as `X-Request-Id`.
  Passwords, tokens, cookies and keys are redacted, and emails are never
  logged. Unexpected 5xx errors go to Sentry, tagged with the request id and
  scrubbed of personal data, so an error in Sentry leads straight to its
  logs ([runbook](docs/runbook.md#find-an-error-sentry-then-the-logs)).
- **Database migrations**: numbered SQL files in `server/migrations/`,
  tracked in a `schema_migrations` table with checksums, so each runs once.
  All pending migrations run in one transaction, behind a lock. The runner
  has read-only `--check`, a rolled-back `--dry-run`, and `--baseline` for a
  database that was built by hand (see
  [docs/database-migrations.md](docs/database-migrations.md)). Timestamps
  are `timestamptz`.
- **Tests + CI**: 411 frontend tests (Vitest + React Testing Library) and
  450 backend tests (`node:test`), including integration tests of the real
  API on Postgres 17 in CI, run with lint and a production build on every
  push and PR via GitHub Actions.
- Also: email/password auth with verification and password reset, a
  dashboard with an activity chart, project CRUD with debounced search, notifications, an activity feed, user preferences (theme: dark by
  default with no flash on load, light or system on request; accent,
  density, landing page), a Ctrl/Cmd+K command palette, and an
  accessibility pass (semantic HTML, keyboard navigation, ARIA labels,
  WCAG AA contrast in both themes).

## Not built yet

- **Most of an application's details can't be edited yet.** Its page
  (`/pipeline/:id`) has the job ad text, the fit check and the AI helpers; editing notes and
  dates, and seeing a card's history, come in a later PR (the API already
  supports both).
- **The old agents are retired, not deleted yet.** The `agents` table and
  its rows stay in the database (nothing reads or writes them any more) and
  are dropped by a later migration, after a backup.
- **The assistant can't see your data.** Every conversation is a general
  chat with the same system prompt; it has no access to your applications,
  CV or projects, and the system prompt tells it not to invent details
  about them.
- **No measured quality yet.** The helpers' checks catch invented quotes
  and numbers, but not wording that overclaims; an evaluation set that
  measures this comes in the next PR.

## Tech stack

- **Frontend:** React 19, Vite, React Router, TanStack Query
- **Backend:** Node.js, Express
- **Database:** PostgreSQL (Supabase)
- **Email:** Resend (verification/reset links), with a local outbox for
  development (`GET /api/dev/outbox`)
- **Observability:** pino structured logs, Sentry error tracking
- **AI:** Groq in production, for the chat, the CV fit check and the AI
  helpers (strict structured outputs); the chat can use Anthropic Claude instead if
  `ANTHROPIC_API_KEY` is set; mock models for local development
- **Testing/CI:** Vitest, React Testing Library, `node:test`, GitHub Actions
- **Design:** UI designed with [pen.dev](https://www.pen.dev/) (via its MCP tool)

## Run locally

Requires Node.js 22.12+. No database server, Docker or AI key is needed:
the database runs locally on PGlite, and without a key the chat uses the
mock provider.

**1. Database** — in a first terminal:
```bash
cd server
npm install
npm run db:dev       # local Postgres on 127.0.0.1:5433, migrated on start
```
Copy `server/.env.example` to `server/.env` and set the two lines it prints
(`DATABASE_URL` and `DATABASE_POOL_MAX=1`).

**2. Backend** — in a second terminal:
```bash
cd server
npm run dev          # http://localhost:4000
```
Outside production the server refuses to start against a database that
isn't local (or a development Supabase project you name). See
[docs/local-development.md](docs/local-development.md).

**3. Frontend** (in a third terminal, from the repo root):
```bash
npm install
npm run dev          # http://localhost:5173
```

**Environment variables** — `server/.env.example` documents every variable
inline; the essentials:

| Variable | Notes |
|---|---|
| `DATABASE_URL` | Postgres connection string; locally the one `npm run db:dev` prints |
| `DATABASE_POOL_MAX` | Pool size; `1` for the `db:dev` database |
| `DEV_DATABASE_SUPABASE_REF` | Optional: a development-only Supabase project allowed in development |
| `CORS_ORIGIN` | Origin allowed to call this API |
| `FRONTEND_URL` | Where the frontend is deployed — used to build links in verification/reset emails |
| `ANTHROPIC_API_KEY` / `GROQ_API_KEY` | AI provider key(s); falls back to a mock provider when both are unset |
| `RESEND_API_KEY` | Sends real verification/reset emails in production |
| `LOG_LEVEL` | Optional: `debug`, `info` (default), `warn`, … |
| `SENTRY_DSN` | Optional: turns on error tracking; off when empty |
| `TRUST_PROXY_HOPS` | Reverse-proxy hop count used to resolve the real client IP for rate limiting — see Security below |
| `CLEANUP_SECRET` | Shared with the hourly cleanup workflow (`X-Cleanup-Secret`); empty means the endpoint refuses everyone |
| `MAX_LIVE_DEMO_USERS` | Demo accounts allowed at once (default 50) |
| `DEMO_RATE_LIMIT_MAX` / `_WINDOW_MINUTES` | New demo accounts per IP per window (default 5 per 60 min) |
| `DEMO_MAX_CONVERSATIONS_PER_USER` / `DEMO_MAX_AI_MESSAGES_PER_USER_PER_DAY` | Demo account caps (default 4 and 10) |
| `ANALYSIS_MODEL` | Optional: the Groq model for the CV fit check (default `openai/gpt-oss-120b`; it must support strict structured outputs) |
| `MAX_ANALYSES_PER_USER_PER_DAY` / `DEMO_MAX_ANALYSES_PER_USER_PER_DAY` | Fit checks per account per day (default 10 and 2) |
| `ANALYSIS_RATE_LIMIT_MAX` / `_WINDOW_MINUTES` | Fit checks a user may start per window (default 5 per minute); the AI helpers use the same speed limit, counted separately |
| `MAX_HELPER_RUNS_PER_USER_PER_DAY` / `DEMO_MAX_HELPER_RUNS_PER_USER_PER_DAY` | AI helper runs per account per day, all helpers together (default 10 and 2) |
| `DEMO_EMAIL` | Temporary: the old shared demo account, exempted from the per-email login limit until it is deleted |

## Testing

```bash
npm test
```

411 tests (Vitest + React Testing Library) covering hooks, contexts, pages,
and components, including Markdown sanitizing, the chat's live regions,
the "Try the demo" button (including a double click) and the demo banner's
countdown.

Backend tests use Node's built-in test runner:

```bash
cd server && npm test
```

450 tests. Unit tests cover the rate limiters (login/email throttling,
IP-spoofing resistance, the demo-account exemption), the chat service, the
AI providers, the development-database guard, log redaction and request
ids, what is (and isn't) sent to Sentry, and the database: the
migration runner, the TEXT-to-timestamptz conversion, rollback files, and
every changed repository query.

Integration tests (`server/test/`) run the real API over HTTP on a fresh,
migrated database per file: sign-up, verification, login, logout and
password reset; that one user can never read or change another user's
data; the chat cost caps; the demo sandbox (isolation between visitors, the
per-IP limit, the 50-account cap under concurrent requests, the stricter
caps, the cleanup and its secret, no emails to demo accounts); and that the migrated schema matches the
migrations exactly. Locally they use [PGlite](https://pglite.dev/) (real
Postgres in memory, no server needed); in CI, Postgres 17. Details in
[docs/local-development.md](docs/local-development.md).

## Continuous integration

Every push and pull request to `main` runs through GitHub Actions
(`.github/workflows/ci.yml`): install, lint, the full test suite, and a
production build for the frontend. The backend job starts a Postgres 17
service container (the version Supabase runs), applies every migration with
the same CLI used for production, fails on schema drift, then runs the unit
and integration tests and a syntax check of every source file. A red ✗ means something
is actually broken — lint errors, failing tests, or a build that doesn't
compile — before it ever reaches `main`, let alone the deployed app. See
the **Actions** tab on GitHub for run history.

A separate scheduled workflow (`.github/workflows/keepalive.yml`) checks the
live demo daily. It tells "backend down" apart from "database down", opens a
GitHub issue labelled `outage` when the check fails and closes it on recovery.
What to do when it fires is in [docs/runbook.md](docs/runbook.md).

Another (`.github/workflows/cleanup-demo.yml`) runs every hour and deletes
expired demo accounts by calling `POST /api/internal/cleanup-demo` with the
`CLEANUP_SECRET` header. It uses `curl --fail`, so a refused call turns the
run red instead of passing silently.

## Security

**Rate limiting behind the Vercel → Render proxy chain.** The live deployment's
request path is browser → Vercel (rewrites `/api/*` to Render) → Cloudflare (in
front of Render) → Render's own internal proxy → the app. `TRUST_PROXY_HOPS`
(see `server/.env.example`) tells Express how many of those hops to trust when
resolving the real client IP from `X-Forwarded-For`, and production is
configured with `TRUST_PROXY_HOPS=4` on Render to account for that full chain.
This was confirmed directly from Render's own logs via temporary debug
logging: `X-Forwarded-For` consistently carried exactly 4 entries per request
(the real client, Vercel's egress IP on AWS, a Cloudflare IP in front of
Render, and a Render-internal `10.x` address), and the process id stayed
constant across requests, confirming a single backend instance rather than
several independently-counting ones.

Even so, **the IP-based rate limit is treated as best-effort, not as the
primary defense** — Vercel's rewrite can let a spoofed `X-Forwarded-For` pass
through as the first entry of the header on its way to Render, so `req.ip`
isn't fully trustworthy by construction, hop count aside. `loginLimiter`,
`forgotPasswordLimiter`, and `resendVerificationLimiter` (all keyed by
`req.ip`) sit alongside — not instead of — limiters keyed by the normalized
account email (`loginPerEmailLimiter`, `forgotPasswordPerEmailLimiter`,
`resendVerificationPerEmailLimiter`, see `server/src/middleware/rateLimiters.js`).
No amount of IP or `X-Forwarded-For` manipulation can move a request into a
different email's bucket, so these hold regardless. The AI usage caps
(`MAX_CONVERSATIONS_PER_USER`, `MAX_AI_MESSAGES_PER_USER_PER_DAY`,
`MAX_ANALYSES_PER_USER_PER_DAY`, `MAX_HELPER_RUNS_PER_USER_PER_DAY`, and
`MAX_AI_CALLS_PER_DAY`, one budget shared by the chat, the fit checks and the
AI helpers — see `server/src/config/env.js`) are the real
backstop against cost abuse specifically: they bound total spend regardless of
how fast or from how many apparent IPs a user or script hits the API.

**AI output is treated as untrusted.** Assistant replies are rendered as
Markdown without parsing raw HTML, then sanitized with `rehype-sanitize`
(GitHub's allowlist schema), so a reply containing `<script>`, event-handler
attributes or `javascript:` links can't execute, including inside GFM tables.
The sanitizer also prefixes footnote ids with `user-content-` so a reply
can't clobber the app's own element ids. Covered by component tests. Links
open in a new tab with `rel="noopener noreferrer"`.

**Uploads are checked on the server.** A CV must start with the PDF magic bytes
(`%PDF-`), be at most 5 MB and 20 pages; the name and type the browser sends
are ignored. Storage keys are made by the server (`users/<id>/<uuid>.pdf`),
never from the file name. Production refuses uploads rather than writing to
Render's disk, and a file whose database row can't be saved is removed again.

**Links people paste are checked.** A job posting's link is stored only if it
is an `http:` or `https:` URL: `javascript:`, `data:` and `vbscript:` links
would run code when clicked once the board shows them. Covered by route tests.

**Sessions end on time, and the browser forgets the last user.** The server
checks both the session's and the user's `expires_at` on every request, so an
expired demo is signed out at once; the hourly cleanup only deletes the rows
later. Integration tests cover every protected route. In the browser, when the
signed-in person changes (logout, login, "Try the demo"), the TanStack Query
cache is wiped: the query keys are not per user, so on a shared computer the
next person could otherwise see the last one's cached pages for a moment.
Requests still on their way with the old cookie are cancelled, and a slow
session restore can't overwrite a newer sign-in. Logout also removes every
cached copy of the user's preferences from `localStorage`; nothing is kept in
`sessionStorage`. Covered by component tests.

## Architecture note: the Postgres migration

The app originally ran on a single local SQLite file. It was migrated to
Postgres/Supabase incrementally, one repository at a time, rather than as a
single rewrite: each `db/*Repository.js` module was converted from
synchronous `better-sqlite3` calls to async `pg` queries independently,
keeping the same function signatures so calling routes needed minimal
changes. Data-fetching on the frontend followed the same incremental
approach, moving page-by-page from hand-rolled `useEffect`/`useState`
fetching to TanStack Query, which also brought in cache invalidation,
optimistic updates, and request de-duplication without a big-bang
rewrite. Since then the schema has moved from SQL pasted in by hand to
migrations, and timestamps from SQLite-style TEXT to `timestamptz`. The one
piece intentionally left on SQLite is the local
development email outbox (`server/data/dev-outbox.db`) — a throwaway
convenience for reading back verification/reset links locally, not part
of the app's real data.

## License: MIT
