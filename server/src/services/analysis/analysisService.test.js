// startFitAnalysis with fake dependencies: the order of the checks, the caps,
// and that a failed AI call is saved, not thrown.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { env } from '../../config/env.js'
import { GLOBAL_DAILY_AI_LIMIT_MESSAGE } from '../../config/chat.js'
import { ANALYSIS_ERRORS, analysisCapFor, startFitAnalysis } from './analysisService.js'

const FAILED_BUSY = { status: 'failed', error: 'AI is busy, try again in a minute.', model: 'm', inputTokens: null }

function deps(overrides = {}) {
  const calls = { saved: [], ran: 0 }
  return {
    calls,
    getAnalysisModel: () => ({ model: 'm', call: async () => {} }),
    getApplicationByIdForUser: async () => ({ id: 7, job_posting: { raw_text: 'We need React.' } }),
    getDocumentForUser: async () => ({ id: 3, extracted_text: 'Skills: React' }),
    countAiCallsSince: async () => 0,
    countAnalysesByUserSince: async () => 0,
    runFitAnalysis: async () => {
      calls.ran += 1
      return { status: 'succeeded', report: {} }
    },
    createAnalysis: async (row) => {
      calls.saved.push(row)
      return 42
    },
    ...overrides,
  }
}

const input = { userId: 1, applicationId: 7, documentId: 3 }

async function refusal(d, extra = {}) {
  const error = await startFitAnalysis({ ...input, ...extra }, d).catch((e) => e)
  assert.ok(error instanceof Error, 'expected a refusal')
  assert.equal(d.calls.ran, 0, 'no AI call after a refusal')
  assert.equal(d.calls.saved.length, 0)
  return error
}

test('runs and saves the analysis, returning its id', async () => {
  const d = deps()
  const { id, result } = await startFitAnalysis(input, d)
  assert.equal(id, 42)
  assert.equal(result.status, 'succeeded')
  assert.equal(d.calls.saved[0].applicationId, 7)
})

test('a failed AI call (a Groq 429) is saved as failed and returned, not thrown', async () => {
  const d = deps({ runFitAnalysis: async () => FAILED_BUSY })
  const { result } = await startFitAnalysis(input, d)
  assert.equal(result.error, 'AI is busy, try again in a minute.')
  assert.equal(d.calls.saved[0].result, FAILED_BUSY)
})

test('no model (production without a Groq key) is a 503', async () => {
  const error = await refusal(deps({ getAnalysisModel: () => null }))
  assert.equal(error.status, 503)
  assert.equal(error.message, ANALYSIS_ERRORS.notSetUp)
})

test('missing application or CV is a 404; empty job ad or CV text is a 400', async () => {
  assert.equal((await refusal(deps({ getApplicationByIdForUser: async () => null }))).status, 404)
  assert.equal((await refusal(deps({ getDocumentForUser: async () => null }))).message, ANALYSIS_ERRORS.cvNotFound)
  const noAd = await refusal(deps({ getApplicationByIdForUser: async () => ({ job_posting: { raw_text: null } }) }))
  assert.equal(noAd.message, ANALYSIS_ERRORS.noJobAd)
  const blankCv = await refusal(deps({ getDocumentForUser: async () => ({ extracted_text: '   ' }) }))
  assert.equal(blankCv.status, 400)
  assert.equal(blankCv.message, ANALYSIS_ERRORS.noCvText)
})

test('the site-wide daily AI budget is a 503', async () => {
  const error = await refusal(deps({ countAiCallsSince: async () => env.aiUsageCaps.maxAiCallsPerDay }))
  assert.equal(error.status, 503)
  assert.equal(error.message, GLOBAL_DAILY_AI_LIMIT_MESSAGE)
})

test("a user's daily analyses are a 429; the demo's cap is lower", async () => {
  assert.ok(analysisCapFor({ isDemo: true }) < analysisCapFor())
  const real = await refusal(deps({ countAnalysesByUserSince: async () => analysisCapFor() }))
  assert.equal(real.status, 429)

  const demoCap = analysisCapFor({ isDemo: true })
  const demo = await refusal(deps({ countAnalysesByUserSince: async () => demoCap }), { isDemo: true })
  assert.match(demo.message, new RegExp(`your ${demoCap} fit analyses`))
  // One below the cap still runs.
  const d = deps({ countAnalysesByUserSince: async () => demoCap - 1 })
  await startFitAnalysis({ ...input, isDemo: true }, d)
  assert.equal(d.calls.ran, 1)
})
