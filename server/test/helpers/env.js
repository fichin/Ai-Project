// Must run before anything imports src/config/env.js, so test/helpers/app.js
// imports it first. dotenv never overrides a variable that is already set,
// even to '', so whatever server/.env holds (real AI keys, a real
// DATABASE_URL) cannot reach the tests.
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

const forced = {
  NODE_ENV: 'test',
  RENDER: '',
  // The helpers hand the app its pool directly; nothing may fall back to this.
  DATABASE_URL: '',
  // No keys: the app picks the mock AI provider and the console mail provider.
  ANTHROPIC_API_KEY: '',
  GROQ_API_KEY: '',
  RESEND_API_KEY: '',
  // Each test process gets its own outbox file, so parallel files can't collide.
  DATABASE_PATH: path.join(tmpdir(), `ai-project-outbox-${process.pid}-${randomBytes(4).toString('hex')}.db`),
  // Pinned, so a value in server/.env can't change what the quota tests
  // expect. Small enough to reach in a test; the daily cap sits above the
  // per-conversation cap (10) so each limit can be hit on its own.
  MAX_CONVERSATIONS_PER_USER: '2',
  MAX_AI_MESSAGES_PER_USER_PER_DAY: '12',
  MAX_AI_CALLS_PER_DAY: '100000',
  // Demo accounts: 4 conversations like production (2 seeded + 2 new), and a
  // daily cap well below the real users' 12, so a test can tell them apart.
  DEMO_MAX_CONVERSATIONS_PER_USER: '4',
  DEMO_MAX_AI_MESSAGES_PER_USER_PER_DAY: '3',
  // Fit analyses: small enough to reach, the demo's below the real users'.
  MAX_ANALYSES_PER_USER_PER_DAY: '3',
  DEMO_MAX_ANALYSES_PER_USER_PER_DAY: '2',
  // AI helper runs, the same way.
  MAX_HELPER_RUNS_PER_USER_PER_DAY: '3',
  DEMO_MAX_HELPER_RUNS_PER_USER_PER_DAY: '2',
  // No Groq key above, so analyses use the offline mock model.
  ANALYSIS_MODEL: '',
  // Lowered only in test/demoLimits.test.js, which runs in its own process.
  MAX_LIVE_DEMO_USERS: '100000',
  CLEANUP_SECRET: 'test-cleanup-secret',
  TRUST_PROXY_HOPS: '0',
  FRONTEND_URL: 'http://localhost:5173',
  // Uploads go to the local-disk driver, in a folder of this test process.
  STORAGE_DRIVER: '',
  SUPABASE_URL: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
  LOCAL_STORAGE_DIR: path.join(tmpdir(), `ai-project-uploads-${process.pid}-${randomBytes(4).toString('hex')}`),
}

// Rate limits are tested on their own (rateLimiters.test.js); here they would
// only make tests depend on how many requests earlier tests sent.
const RATE_LIMITS = ['LOGIN', 'LOGIN_PER_EMAIL', 'REGISTER', 'FORGOT_PASSWORD', 'FORGOT_PASSWORD_PER_EMAIL',
  'RESEND_VERIFICATION', 'RESEND_VERIFICATION_PER_EMAIL', 'CHAT', 'ANALYSIS', 'DEMO']
for (const name of RATE_LIMITS) forced[`${name}_RATE_LIMIT_MAX`] = '100000'

Object.assign(process.env, forced)

export const OUTBOX_PATH = forced.DATABASE_PATH
export const UPLOADS_DIR = forced.LOCAL_STORAGE_DIR
