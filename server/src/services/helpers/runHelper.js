import { env } from '../../config/env.js'
import { callGroqStructured } from '../analysis/groqStructured.js'
import { inputsHash } from '../analysis/pricing.js'
import { runStructuredTask } from '../analysis/runStructuredTask.js'
import { CV_TAILOR } from './cvTailor.js'
import { COVER_LETTER } from './coverLetter.js'
import { INTERVIEW_COACH } from './interviewCoach.js'

// The three helpers, each allowed by helper_runs' CHECK (0008).
export const HELPERS = Object.fromEntries([CV_TAILOR, COVER_LETTER, INTERVIEW_COACH].map((helper) => [helper.kind, helper]))

export const isAvailableHelper = (kind) => Object.hasOwn(HELPERS, kind ?? '')

// Same rules as the fit check's getAnalysisModel: Groq when a key is set; the
// helper's own offline mock in development and tests; null in production
// without a key (the route answers 503), never a silent mock.
export function getHelperModel(kind, config = env) {
  if (config.groqApiKey) {
    return {
      model: config.analysisModel,
      call: (request) => callGroqStructured({ apiKey: config.groqApiKey, model: config.analysisModel, ...request }),
    }
  }
  if (config.nodeEnv === 'production') return null
  return { model: 'mock', call: HELPERS[kind].mock }
}

// Always resolves, never throws: a result ready to save as succeeded or failed.
export function runHelper(kind, { jobAdText, cvText }, helperModel = getHelperModel(kind)) {
  const helper = HELPERS[kind]
  return runStructuredTask(
    {
      label: helper.label,
      messages: helper.buildMessages({ jobAdText, cvText }),
      schema: helper.schema,
      schemaName: helper.schemaName,
      validate: (output) => helper.validate(output, { cvText, jobAdText }),
      promptVersion: helper.promptVersion,
      inputsHash: inputsHash({ cvText, jobAdText, promptVersion: helper.promptVersion }),
    },
    helperModel,
  )
}
