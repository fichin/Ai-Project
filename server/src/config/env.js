import 'dotenv/config'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const defaultDevOutboxDbPath = path.join(serverRoot, 'data', 'dev-outbox.db')

const nodeEnv = process.env.NODE_ENV || 'development'

function intEnv(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : fallback
}

function minutes(n) {
  return n * 60 * 1000
}

export const env = {
  nodeEnv,
  // See lib/logger.js. Empty means "pick the default for this environment".
  logLevel: (process.env.LOG_LEVEL || '').trim().toLowerCase(),
  // node --test sets this in every test process, including unit tests that
  // never set NODE_ENV=test.
  underTestRunner: Boolean(process.env.NODE_TEST_CONTEXT),
  port: process.env.PORT || 4000,
  // Render puts exactly one reverse proxy in front of this app, which
  // appends the real client IP as the LAST entry of X-Forwarded-For and
  // otherwise passes through whatever the client sent untouched. Express's
  // "trust proxy" set to this hop count makes `req.ip` resolve to that last
  // entry regardless of how many fake addresses an attacker prepends to the
  // front of the header — see rateLimiters.js, which relies on req.ip for
  // its per-IP limits. 0 locally: there's no proxy in front of a dev
  // server, so trust nothing from the header and use the raw socket address.
  trustProxyHops: intEnv('TRUST_PROXY_HOPS', nodeEnv === 'production' ? 1 : 0),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  // Where the frontend is actually deployed — used to build the links sent
  // in verification/reset emails (see services/mail/templates.js). Kept
  // separate from corsOrigin: that one is a security boundary (which origin
  // the API accepts requests/cookies from), this one is just "where users
  // land when they click an email link" — the two happen to share a value
  // today but aren't the same concern.
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5',
  // Free-tier fallback AI provider (see services/ai/index.js) — only used
  // when ANTHROPIC_API_KEY isn't set, so a real key always takes priority.
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
  // The CV-to-job fit analysis (PR 12) always uses Groq, whatever the chat
  // uses, and needs a model with strict structured outputs (Groq's docs).
  analysisModel: (process.env.ANALYSIS_MODEL || 'openai/gpt-oss-120b').trim(),
  resendApiKey: process.env.RESEND_API_KEY || '',
  // Postgres/Supabase connection string — this is the app's real database
  // (see postgresClient.js and every db/*Repository.js file).
  databaseUrl: process.env.DATABASE_URL || '',
  // pg's own default. The PGlite dev server shares one session across all
  // connections, so it needs 1 or concurrent transactions would mix.
  databasePoolMax: intEnv('DATABASE_POOL_MAX', 10),
  // Opt-in for developing against a second, non-production Supabase project
  // (see config/databaseGuard.js). Refs are lowercase in every Supabase URL.
  devDatabaseSupabaseRef: (process.env.DEV_DATABASE_SUPABASE_REF || '').trim().toLowerCase(),
  // Render sets RENDER=true on every service; a second sign we're in production.
  onRender: Boolean(process.env.RENDER),
  // Error tracking is off unless this is set (see lib/sentry.js), so local
  // runs, tests and CI never send anything.
  sentryDsn: (process.env.SENTRY_DSN || '').trim(),
  // Render sets the deployed commit; Sentry shows it as the release, so an
  // error points at the exact code that threw it.
  release: process.env.RENDER_GIT_COMMIT || undefined,
  // Local SQLite file for the dev-only email outbox ONLY (see
  // db/devOutboxDb.js) — not the app's database, which is Postgres above.
  devOutboxDbPath: process.env.DATABASE_PATH || defaultDevOutboxDbPath,
  // The public demo account's email (its password is intentionally public
  // on the login page too) — see middleware/rateLimiters.js, which exempts
  // this one address from loginPerEmailLimiter so a stranger spamming
  // wrong passwords at it can't lock out real demo users. Pre-normalized
  // (trim + lowercase) so it compares directly against the same
  // normalization the limiter applies to every request's email.
  demoEmail: (process.env.DEMO_EMAIL || 'demo@example.com').trim().toLowerCase(),
  // Per-route rate limits (see middleware/rateLimiters.js). All
  // env-configurable so limits can be tuned in production without a code
  // change; defaults match this app's actual traffic shape as a demo.
  rateLimits: {
    login: {
      windowMs: minutes(intEnv('LOGIN_RATE_LIMIT_WINDOW_MINUTES', 15)),
      max: intEnv('LOGIN_RATE_LIMIT_MAX', 10),
    },
    // Keyed by email instead of IP (see middleware/rateLimiters.js) — a
    // backstop for when req.ip isn't trustworthy (see trustProxyHops
    // above). skipSuccessfulRequests on this one only: a correct password
    // shouldn't count against the account's own limit, only wrong ones.
    loginPerEmail: {
      windowMs: minutes(intEnv('LOGIN_PER_EMAIL_RATE_LIMIT_WINDOW_MINUTES', 15)),
      max: intEnv('LOGIN_PER_EMAIL_RATE_LIMIT_MAX', 10),
    },
    register: {
      windowMs: minutes(intEnv('REGISTER_RATE_LIMIT_WINDOW_MINUTES', 60)),
      max: intEnv('REGISTER_RATE_LIMIT_MAX', 5),
    },
    forgotPassword: {
      windowMs: minutes(intEnv('FORGOT_PASSWORD_RATE_LIMIT_WINDOW_MINUTES', 60)),
      max: intEnv('FORGOT_PASSWORD_RATE_LIMIT_MAX', 3),
    },
    // Keyed by the target email instead of IP, in addition to the IP limit
    // above — otherwise a single victim email could still be flooded with
    // reset emails from many different IPs.
    forgotPasswordPerEmail: {
      windowMs: minutes(intEnv('FORGOT_PASSWORD_PER_EMAIL_RATE_LIMIT_WINDOW_MINUTES', 60)),
      max: intEnv('FORGOT_PASSWORD_PER_EMAIL_RATE_LIMIT_MAX', 3),
    },
    resendVerification: {
      windowMs: minutes(intEnv('RESEND_VERIFICATION_RATE_LIMIT_WINDOW_MINUTES', 60)),
      max: intEnv('RESEND_VERIFICATION_RATE_LIMIT_MAX', 3),
    },
    // Same rationale as forgotPasswordPerEmail above.
    resendVerificationPerEmail: {
      windowMs: minutes(intEnv('RESEND_VERIFICATION_PER_EMAIL_RATE_LIMIT_WINDOW_MINUTES', 60)),
      max: intEnv('RESEND_VERIFICATION_PER_EMAIL_RATE_LIMIT_MAX', 3),
    },
    chat: {
      windowMs: minutes(intEnv('CHAT_RATE_LIMIT_WINDOW_MINUTES', 1)),
      max: intEnv('CHAT_RATE_LIMIT_MAX', 20),
    },
    // Every POST /demo creates a user and about 30 rows of sample data, so
    // one script must not be able to fill the 50 demo slots on its own.
    // Fit analyses, per user: a few a minute is plenty for a person and keeps
    // a script from hammering Groq with calls the daily cap doesn't count
    // (ones Groq turns away with a 429).
    analysis: {
      windowMs: minutes(intEnv('ANALYSIS_RATE_LIMIT_WINDOW_MINUTES', 1)),
      max: intEnv('ANALYSIS_RATE_LIMIT_MAX', 5),
    },
    demo: {
      windowMs: minutes(intEnv('DEMO_RATE_LIMIT_WINDOW_MINUTES', 60)),
      max: intEnv('DEMO_RATE_LIMIT_MAX', 5),
    },
  },
  // Live = not expired yet. Bounds the rows and the AI quota that anonymous
  // visitors can hold at once (see routes/demo.routes.js).
  maxLiveDemoUsers: intEnv('MAX_LIVE_DEMO_USERS', 50),
  // Shared with the hourly GitHub Action that calls POST /api/internal/cleanup-demo.
  // Empty means the endpoint refuses everyone (see middleware/requireCleanupSecret.js).
  cleanupSecret: (process.env.CLEANUP_SECRET || '').trim(),
  // Where uploaded CVs go (PR 11, services/storage). 'supabase' in
  // production; anything else means the local disk, which production never
  // uses (Render's disk is wiped on every deploy).
  storageDriver: (process.env.STORAGE_DRIVER || '').trim().toLowerCase(),
  supabaseUrl: (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
  // Bypasses every Supabase access rule: only ever on the server (Render),
  // never in the frontend, never logged.
  supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  supabaseStorageBucket: (process.env.SUPABASE_STORAGE_BUCKET || 'cvs').trim(),
  localStorageDir: process.env.LOCAL_STORAGE_DIR || path.join(serverRoot, 'data', 'uploads'),
  // Cost caps independent of rate limiting above: rate limits bound how
  // *fast* a user can hit the API, these bound how *much* real AI-provider
  // quota the demo spends in total — a user staying well under the rate
  // limit could still rack up real cost over a day without these. See
  // services/chatService.js for where they're enforced.
  aiUsageCaps: {
    maxConversationsPerUser: intEnv('MAX_CONVERSATIONS_PER_USER', 5),
    maxAiMessagesPerUserPerDay: intEnv('MAX_AI_MESSAGES_PER_USER_PER_DAY', 30),
    // CV-to-job fit analyses (PR 12); also counted in maxAiCallsPerDay.
    maxAnalysesPerUserPerDay: intEnv('MAX_ANALYSES_PER_USER_PER_DAY', 10),
    // AI helper runs (PR 13a): one cap shared by the CV tailor, the cover
    // letter and the interview coach, separate from the fit check's; also
    // counted in maxAiCallsPerDay.
    maxHelperRunsPerUserPerDay: intEnv('MAX_HELPER_RUNS_PER_USER_PER_DAY', 10),
    // Global kill switch, because a burst of new signups could get past the
    // per-user caps and run up a day's AI bill.
    maxAiCallsPerDay: intEnv('MAX_AI_CALLS_PER_DAY', 300),
    // Anyone can get a demo account in one click, so it gets less than an
    // account someone registered for. The 2 seeded conversations count
    // toward the 4, leaving room for 2 new chats.
    demo: {
      maxConversationsPerUser: intEnv('DEMO_MAX_CONVERSATIONS_PER_USER', 4),
      maxAiMessagesPerUserPerDay: intEnv('DEMO_MAX_AI_MESSAGES_PER_USER_PER_DAY', 10),
      // Every live analysis is a real AI call; the seeded report shows the rest.
      maxAnalysesPerUserPerDay: intEnv('DEMO_MAX_ANALYSES_PER_USER_PER_DAY', 2),
      // Live helper runs; the seeded samples show the rest.
      maxHelperRunsPerUserPerDay: intEnv('DEMO_MAX_HELPER_RUNS_PER_USER_PER_DAY', 2),
    },
  },
}
