import { env } from '../../config/env.js'
import { logger } from '../../lib/logger.js'
import { REPORT_JSON_SCHEMA, validateReport } from './reportSchema.js'
import { findFabricatedEvidence } from './evidence.js'
import { PROMPT_VERSION, buildFitAnalysisMessages } from './prompt.js'
import { costUsd, inputsHash } from './pricing.js'
import { AiBusyError, callGroqStructured } from './groqStructured.js'
import { callMockModel } from './mockModel.js'

export const MESSAGES = {
  busy: 'AI is busy, try again in a minute.',
  unreachable: "The AI service didn't answer. Try again later.",
  invalidTwice: "The AI's answer didn't pass our checks, even on a second try. Try again.",
}

// Groq when a key is set (any environment); the offline mock in development
// and tests; null in production without a key, so the route answers 503.
// Production never falls back silently (like getStorage): a mock report
// saved as "succeeded" would look like real AI to a user.
export function getAnalysisModel(config = env) {
  if (config.groqApiKey) {
    return {
      model: config.analysisModel,
      call: (request) => callGroqStructured({ apiKey: config.groqApiKey, model: config.analysisModel, ...request }),
    }
  }
  if (config.nodeEnv === 'production') return null
  return { model: 'mock', call: callMockModel }
}

// Why an answer can't be used, or [] when it can.
function problemsWith(answer, cvText) {
  if (answer.cutOff) return ["The answer was cut off at the token limit."]
  let report
  try {
    report = JSON.parse(answer.content)
  } catch {
    return ['The answer is not valid JSON.']
  }
  const problems = validateReport(report)
  if (problems.length > 0) return problems
  const fabricated = findFabricatedEvidence(cvText, report)
  if (fabricated.length > 0) return fabricated.map((skill) => `The quote for "${skill}" is not in the CV.`)
  return []
}

const add = (a, b) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0))

// Always resolves, never throws: a result ready to save as succeeded or failed.
export async function runFitAnalysis({ jobAdText, cvText }, analysisModel = getAnalysisModel()) {
  const { model, call } = analysisModel
  let messages = buildFitAnalysisMessages({ jobAdText, cvText })
  const started = Date.now()
  let inputTokens = null
  let outputTokens = null

  const finish = (fields) => ({
    model,
    promptVersion: PROMPT_VERSION,
    inputsHash: inputsHash({ cvText, jobAdText, promptVersion: PROMPT_VERSION }),
    inputTokens,
    outputTokens,
    latencyMs: Date.now() - started,
    costUsd: costUsd(model, { inputTokens, outputTokens }),
    ...fields,
  })

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let answer
    try {
      answer = await call({ messages, schema: REPORT_JSON_SCHEMA })
    } catch (error) {
      // No retry on a 429: asking again at once only makes the limit worse.
      if (error instanceof AiBusyError) return finish({ status: 'failed', error: MESSAGES.busy })
      logger.warn({ err: error, model }, 'fit analysis: AI call failed')
      return finish({ status: 'failed', error: MESSAGES.unreachable })
    }
    inputTokens = add(inputTokens, answer.inputTokens)
    outputTokens = add(outputTokens, answer.outputTokens)

    const problems = problemsWith(answer, cvText)
    if (problems.length === 0) return finish({ status: 'succeeded', report: JSON.parse(answer.content) })

    logger.warn({ model, attempt, problems }, 'fit analysis: answer rejected')
    // One more try, told exactly what was wrong.
    messages = [
      ...messages,
      { role: 'assistant', content: answer.content },
      { role: 'user', content: `Your answer was rejected:\n- ${problems.join('\n- ')}\nAnswer again, fixing these.` },
    ]
  }
  return finish({ status: 'failed', error: MESSAGES.invalidTwice })
}
