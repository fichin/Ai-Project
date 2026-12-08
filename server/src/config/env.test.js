import { test } from 'node:test'
import assert from 'node:assert/strict'

const DEMO_VARS = [
  'DEMO_RATE_LIMIT_WINDOW_MINUTES',
  'DEMO_RATE_LIMIT_MAX',
  'MAX_LIVE_DEMO_USERS',
  'DEMO_MAX_CONVERSATIONS_PER_USER',
  'DEMO_MAX_AI_MESSAGES_PER_USER_PER_DAY', 'DEMO_MAX_ANALYSES_PER_USER_PER_DAY', 'MAX_ANALYSES_PER_USER_PER_DAY', 'ANALYSIS_RATE_LIMIT_MAX',
  'MAX_HELPER_RUNS_PER_USER_PER_DAY', 'DEMO_MAX_HELPER_RUNS_PER_USER_PER_DAY',
]

test('the demo limits default to the numbers agreed for production', async () => {
  // '' means "use the default", and dotenv never overrides a variable that is
  // already set, so a value in server/.env can't change this test.
  for (const name of DEMO_VARS) process.env[name] = ''
  // The query string loads a fresh copy of the module that reads the env above.
  const { env } = await import('./env.js?demo-defaults')

  assert.equal(env.rateLimits.demo.max, 5)
  assert.equal(env.rateLimits.demo.windowMs, 60 * 60 * 1000)
  assert.equal(env.maxLiveDemoUsers, 50)
  assert.deepEqual(env.aiUsageCaps.demo, {
    maxConversationsPerUser: 4,
    maxAiMessagesPerUserPerDay: 10,
    maxAnalysesPerUserPerDay: 2,
    maxHelperRunsPerUserPerDay: 2,
  })
  // PR 12: 10 fit analyses a day for a real user, 5 started a minute at most.
  assert.equal(env.aiUsageCaps.maxAnalysesPerUserPerDay, 10)
  assert.equal(env.rateLimits.analysis.max, 5)
  // PR 13a: 10 AI helper runs a day for a real user, all helpers together.
  assert.equal(env.aiUsageCaps.maxHelperRunsPerUserPerDay, 10)
})
