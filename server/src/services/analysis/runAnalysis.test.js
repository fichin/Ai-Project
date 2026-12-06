// The Groq call and the whole analysis, with fakes only: no test reaches Groq.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { AiBusyError, AiCallError, buildStructuredRequest, callGroqStructured } from './groqStructured.js'
import { MESSAGES, getAnalysisModel, runFitAnalysis } from './runAnalysis.js'
import { callMockModel, mockFitReport } from './mockModel.js'
import { REPORT_JSON_SCHEMA, validateReport } from './reportSchema.js'
import { findFabricatedEvidence } from './evidence.js'

const CV = `Sam Rivera
Skills: React, TypeScript, Vitest
Built a kanban board with keyboard support.`
const JOB_AD = 'Frontend Developer. We need React, TypeScript and GraphQL.'

const GOOD = {
  required_skills: ['React', 'TypeScript', 'GraphQL'],
  matched: [
    { skill: 'React', evidence: 'Skills: React, TypeScript' },
    { skill: 'TypeScript', evidence: 'React, TypeScript, Vitest' },
  ],
  missing: ['GraphQL'],
  score: 68,
  reasons: ['React and TypeScript are shown.', 'GraphQL is not.'],
}

function answer(content, fields = {}) {
  return { content: typeof content === 'string' ? content : JSON.stringify(content), inputTokens: 1000, outputTokens: 400, cutOff: false, ...fields }
}

// A fake model that plays back prepared answers (or throws prepared errors) and records each request.
function fakeModel(...replies) {
  const requests = []
  return {
    requests,
    model: 'openai/gpt-oss-120b',
    call: async (request) => {
      requests.push(request)
      const reply = replies.shift()
      if (reply instanceof Error) throw reply
      return reply
    },
  }
}

function fakeFetch(status, body, headers = {}) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
  }
  return { calls, fetchImpl }
}

describe('callGroqStructured', () => {
  const request = { apiKey: 'test-key', model: 'openai/gpt-oss-120b', messages: [{ role: 'user', content: 'hi' }], schema: REPORT_JSON_SCHEMA }

  test('asks for strict structured output with our schema', () => {
    const body = buildStructuredRequest(request)
    assert.deepEqual(body.response_format, {
      type: 'json_schema',
      json_schema: { name: 'fit_report', strict: true, schema: REPORT_JSON_SCHEMA },
    })
    assert.equal(body.model, 'openai/gpt-oss-120b')
  })

  test('returns the content and the token counts, and sends the key only in the header', async () => {
    const { calls, fetchImpl } = fakeFetch(200, {
      choices: [{ message: { content: '{"score":1}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1200, completion_tokens: 350 },
    })
    const result = await callGroqStructured({ ...request, fetchImpl })
    assert.deepEqual(result, { content: '{"score":1}', inputTokens: 1200, outputTokens: 350, cutOff: false })
    assert.equal(calls[0].init.headers.Authorization, 'Bearer test-key')
    assert.doesNotMatch(calls[0].init.body, /test-key/)
  })

  test('an answer cut off at the token limit is marked', async () => {
    const { fetchImpl } = fakeFetch(200, { choices: [{ message: { content: '{"sco' }, finish_reason: 'length' }] })
    const result = await callGroqStructured({ ...request, fetchImpl })
    assert.equal(result.cutOff, true)
    assert.equal(result.inputTokens, null, 'no usage sent: unknown, not 0')
  })

  test("a 429 is an AiBusyError carrying Groq's retry-after", async () => {
    const { fetchImpl } = fakeFetch(429, 'rate limited', { 'retry-after': '17' })
    const error = await callGroqStructured({ ...request, fetchImpl }).catch((e) => e)
    assert.ok(error instanceof AiBusyError)
    assert.equal(error.retryAfterSeconds, 17)
  })

  test('other error statuses and network failures are AiCallErrors without the key', async () => {
    const { fetchImpl } = fakeFetch(500, 'boom')
    const error = await callGroqStructured({ ...request, fetchImpl }).catch((e) => e)
    assert.ok(error instanceof AiCallError)
    assert.equal(error.status, 500)
    assert.doesNotMatch(error.message, /test-key/)

    const offline = await callGroqStructured({ ...request, fetchImpl: async () => { throw new Error('ECONNRESET') } }).catch((e) => e)
    assert.ok(offline instanceof AiCallError)
    assert.match(offline.message, /ECONNRESET/)
  })
})

describe('runFitAnalysis', () => {
  test('a valid answer with real quotes succeeds, with its tokens, time, cost and fingerprint', async () => {
    const model = fakeModel(answer(GOOD))
    const result = await runFitAnalysis({ jobAdText: JOB_AD, cvText: CV }, model)
    assert.equal(result.status, 'succeeded')
    assert.deepEqual(result.report, GOOD)
    assert.equal(result.model, 'openai/gpt-oss-120b')
    assert.equal(result.promptVersion, 'fit-analysis.v1')
    assert.equal(result.inputTokens, 1000)
    assert.equal(result.outputTokens, 400)
    assert.equal(result.costUsd, 0)
    assert.ok(result.latencyMs >= 0)
    assert.match(result.inputsHash, /^[0-9a-f]{64}$/)
    assert.equal(model.requests.length, 1)
    assert.equal(model.requests[0].schema, REPORT_JSON_SCHEMA)
  })

  test('an invalid answer gets one retry, told what was wrong; tokens of both tries add up', async () => {
    const model = fakeModel(answer('not json'), answer(GOOD))
    const result = await runFitAnalysis({ jobAdText: JOB_AD, cvText: CV }, model)
    assert.equal(result.status, 'succeeded')
    assert.equal(result.inputTokens, 2000)
    assert.equal(result.outputTokens, 800)
    const retry = model.requests[1].messages
    assert.equal(retry.at(-2).role, 'assistant')
    assert.match(retry.at(-1).content, /The answer is not valid JSON\./)
  })

  test('a made-up quote is rejected and retried; twice means a clear failure', async () => {
    const fabricated = { ...GOOD, matched: [{ skill: 'React', evidence: '5 years of React at Google' }, GOOD.matched[1]] }
    const model = fakeModel(answer(fabricated), answer(fabricated))
    const result = await runFitAnalysis({ jobAdText: JOB_AD, cvText: CV }, model)
    assert.equal(result.status, 'failed')
    assert.equal(result.error, MESSAGES.invalidTwice)
    assert.equal(result.report, undefined)
    assert.match(model.requests[1].messages.at(-1).content, /The quote for "React" is not in the CV\./)
    assert.equal(model.requests.length, 2, 'never a third try')
  })

  test('a cut-off answer counts as invalid', async () => {
    const model = fakeModel(answer('{"sco', { cutOff: true }), answer(GOOD))
    const result = await runFitAnalysis({ jobAdText: JOB_AD, cvText: CV }, model)
    assert.equal(result.status, 'succeeded')
    assert.match(model.requests[1].messages.at(-1).content, /cut off/)
  })

  test('a 429 fails at once with "AI is busy": no retry, tokens unknown', async () => {
    const model = fakeModel(new AiBusyError(20), answer(GOOD))
    const result = await runFitAnalysis({ jobAdText: JOB_AD, cvText: CV }, model)
    assert.equal(result.status, 'failed')
    assert.equal(result.error, 'AI is busy, try again in a minute.')
    assert.equal(model.requests.length, 1)
    assert.equal(result.inputTokens, null)
    assert.equal(result.outputTokens, null)
    assert.equal(result.costUsd, 0)
  })

  test("any other call error fails with a message that hides the details, and never throws", async () => {
    const model = fakeModel(new AiCallError('Groq answered 500: internal secret detail', 500))
    const result = await runFitAnalysis({ jobAdText: JOB_AD, cvText: CV }, model)
    assert.equal(result.status, 'failed')
    assert.equal(result.error, MESSAGES.unreachable)
    assert.doesNotMatch(result.error, /secret/)
  })

  test('a 429 on the retry keeps the tokens of the first try', async () => {
    const model = fakeModel(answer('not json'), new AiBusyError(null))
    const result = await runFitAnalysis({ jobAdText: JOB_AD, cvText: CV }, model)
    assert.equal(result.error, MESSAGES.busy)
    assert.equal(result.inputTokens, 1000)
  })
})

describe('the mock model', () => {
  test('finds the skills the ad names and quotes the CV line that shows each', () => {
    const report = mockFitReport({ jobAdText: JOB_AD, cvText: CV })
    assert.deepEqual(report.required_skills, ['React', 'TypeScript', 'GraphQL'])
    assert.deepEqual(report.matched.map((m) => m.skill), ['React', 'TypeScript'])
    assert.deepEqual(report.missing, ['GraphQL'])
    assert.equal(report.score, 67)
  })

  test('"Java" in an ad is not matched by "JavaScript" in a CV, and vice versa', () => {
    const report = mockFitReport({ jobAdText: 'We use JavaScript.', cvText: 'Skills: Java' })
    assert.deepEqual(report.missing, ['JavaScript'])
  })

  test('its answers pass the same checks as a real one, even for an ad with no known skill', () => {
    for (const jobAdText of [JOB_AD, 'A friendly team, flexible hours.']) {
      const report = mockFitReport({ jobAdText, cvText: CV })
      assert.deepEqual(validateReport(report), [], jobAdText)
      assert.deepEqual(findFabricatedEvidence(CV, report), [], jobAdText)
    }
  })

  test('runs end to end through runFitAnalysis', async () => {
    const result = await runFitAnalysis({ jobAdText: JOB_AD, cvText: CV }, { model: 'mock', call: callMockModel })
    assert.equal(result.status, 'succeeded')
    assert.equal(result.model, 'mock')
    assert.ok(result.inputTokens > 0)
  })
})

describe('getAnalysisModel', () => {
  test('uses Groq with ANALYSIS_MODEL when a Groq key is set', () => {
    const chosen = getAnalysisModel({ groqApiKey: 'k', analysisModel: 'qwen/some-model' })
    assert.equal(chosen.model, 'qwen/some-model')
  })

  test('uses the offline mock without a key, outside production only', () => {
    assert.equal(getAnalysisModel({ nodeEnv: 'development', groqApiKey: '', analysisModel: 'openai/gpt-oss-120b' }).model, 'mock')
    assert.equal(getAnalysisModel({ nodeEnv: 'test', groqApiKey: '' }).model, 'mock')
  })

  // Like getStorage (PR 11): production never falls back silently. A fake
  // keyword report saved as "succeeded" would look like real AI to a user.
  test('production without a Groq key has no model at all, never the mock', () => {
    assert.equal(getAnalysisModel({ nodeEnv: 'production', groqApiKey: '', analysisModel: 'openai/gpt-oss-120b' }), null)
    assert.equal(getAnalysisModel({ nodeEnv: 'production', groqApiKey: 'k', analysisModel: 'openai/gpt-oss-120b' }).model, 'openai/gpt-oss-120b')
  })
})
