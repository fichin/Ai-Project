import { env } from '../../config/env.js'
import { REPORT_JSON_SCHEMA, validateReport } from './reportSchema.js'
import { findFabricatedEvidence } from './evidence.js'
import { PROMPT_VERSION, buildFitAnalysisMessages } from './prompt.js'
import { inputsHash } from './pricing.js'
import { callGroqStructured } from './groqStructured.js'
import { callMockModel } from './mockModel.js'
import { runStructuredTask } from './runStructuredTask.js'

// Still exported from here: the fit check's tests import them from this file.
export { MESSAGES } from './runStructuredTask.js'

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

// The fit check's own problems with a parsed report, or [] when it is fine.
function problemsWithReport(report, cvText) {
  const problems = validateReport(report)
  if (problems.length > 0) return problems
  const fabricated = findFabricatedEvidence(cvText, report)
  return fabricated.map((skill) => `The quote for "${skill}" is not in the CV.`)
}

// Always resolves, never throws: a result ready to save as succeeded or failed.
export async function runFitAnalysis({ jobAdText, cvText }, analysisModel = getAnalysisModel()) {
  const { output, ...result } = await runStructuredTask(
    {
      label: 'fit analysis',
      messages: buildFitAnalysisMessages({ jobAdText, cvText }),
      schema: REPORT_JSON_SCHEMA,
      validate: (report) => problemsWithReport(report, cvText),
      promptVersion: PROMPT_VERSION,
      inputsHash: inputsHash({ cvText, jobAdText, promptVersion: PROMPT_VERSION }),
    },
    analysisModel,
  )
  return output === undefined ? result : { ...result, report: output }
}
