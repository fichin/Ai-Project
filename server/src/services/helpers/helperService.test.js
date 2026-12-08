// startHelperRun with fake dependencies: the order of the checks, the caps,
// and that a failed AI call is saved, not thrown.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { env } from '../../config/env.js'
import { GLOBAL_DAILY_AI_LIMIT_MESSAGE } from '../../config/chat.js'
import { HELPER_ERRORS, helperCapFor, startHelperRun } from './helperService.js'

const FAILED_BUSY = { status: 'failed', error: 'AI is busy, try again in a minute.', model: 'm', inputTokens: null }

function deps(overrides = {}) {
  const calls = { saved: [], ran: [], counted: [] }
  return {
    calls,
    getHelperModel: () => ({ model: 'm', call: async () => {} }),
    getApplicationByIdForUser: async () => ({ id: 7, job_posting: { raw_text: 'We need React.' } }),
    getDocumentForUser: async () => ({ id: 3, extracted_text: 'Skills: React' }),
    countAiCallsSince: async () => 0,
    countHelperRunsByUserSince: async (...args) => {
      calls.counted.push(args)
      return 0
    },
    runHelper: async (helper, inputs) => {
      calls.ran.push({ helper, inputs })
      return { status: 'succeeded', output: { bullets: [] } }
    },
    createHelperRun: async (row) => {
      calls.saved.push(row)
      return 42
    },
    ...overrides,
  }
}

const input = { userId: 1, applicationId: 7, documentId: 3, helper: 'cv_tailor' }

async function refusal(d, extra = {}) {
  const error = await startHelperRun({ ...input, ...extra }, d).catch((e) => e)
  assert.ok(error instanceof Error, 'expected a refusal')
  assert.equal(d.calls.ran.length, 0, 'no AI call after a refusal')
  assert.equal(d.calls.saved.length, 0)
  return error
}

test('runs the chosen helper on the job ad and CV text, and saves it', async () => {
  const d = deps()
  const { id, result } = await startHelperRun(input, d)
  assert.equal(id, 42)
  assert.equal(result.status, 'succeeded')
  assert.deepEqual(d.calls.ran, [{ helper: 'cv_tailor', inputs: { jobAdText: 'We need React.', cvText: 'Skills: React' } }])
  assert.equal(d.calls.saved[0].helper, 'cv_tailor')
  assert.equal(d.calls.saved[0].applicationId, 7)
  assert.equal(d.calls.saved[0].documentId, 3)
})

test('a failed AI call (a Groq 429) is saved as failed and returned, not thrown', async () => {
  const d = deps({ runHelper: async () => FAILED_BUSY })
  const { result } = await startHelperRun(input, d)
  assert.equal(result.error, 'AI is busy, try again in a minute.')
  assert.equal(d.calls.saved[0].result, FAILED_BUSY)
})

test('an unknown helper, or one not built yet, is a 400', async () => {
  for (const helper of ['job_scout', 'interview_coach', undefined]) {
    const error = await refusal(deps(), { helper })
    assert.equal(error.status, 400)
    assert.equal(error.message, HELPER_ERRORS.unknownHelper)
  }
})

test('no model (production without a Groq key) is a 503', async () => {
  const error = await refusal(deps({ getHelperModel: () => null }))
  assert.equal(error.status, 503)
  assert.equal(error.message, HELPER_ERRORS.notSetUp)
})

test("someone else's (or a missing) application or CV is a 404", async () => {
  assert.equal((await refusal(deps({ getApplicationByIdForUser: async () => null }))).message, HELPER_ERRORS.applicationNotFound)
  assert.equal((await refusal(deps({ getDocumentForUser: async () => null }))).message, HELPER_ERRORS.cvNotFound)
})

test('an empty job ad or CV text is a 400 that says what to add', async () => {
  const noAd = await refusal(deps({ getApplicationByIdForUser: async () => ({ id: 7, job_posting: { raw_text: ' ' } }) }))
  assert.equal(noAd.message, HELPER_ERRORS.noJobAd)
  const noText = await refusal(deps({ getDocumentForUser: async () => ({ id: 3, extracted_text: null }) }))
  assert.equal(noText.message, HELPER_ERRORS.noCvText)
})

test('the site-wide daily AI budget is a 503', async () => {
  const error = await refusal(deps({ countAiCallsSince: async () => env.aiUsageCaps.maxAiCallsPerDay }))
  assert.equal(error.status, 503)
  assert.equal(error.message, GLOBAL_DAILY_AI_LIMIT_MESSAGE)
})

test('the daily helper cap is a 429, smaller for a demo account', async () => {
  const cap = helperCapFor({ isDemo: false })
  const error = await refusal(deps({ countHelperRunsByUserSince: async () => cap }))
  assert.equal(error.status, 429)
  assert.equal(error.message, `You've used your ${cap} AI helper runs for today. Try again tomorrow.`)

  const demoCap = helperCapFor({ isDemo: true })
  assert.ok(demoCap < cap)
  const demo = await refusal(deps({ countHelperRunsByUserSince: async () => demoCap }), { isDemo: true })
  assert.match(demo.message, new RegExp(`your ${demoCap} AI helper runs`))
})
