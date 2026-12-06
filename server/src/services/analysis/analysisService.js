import { env } from '../../config/env.js'
import { GLOBAL_DAILY_AI_LIMIT_MESSAGE } from '../../config/chat.js'
import { daysAgo } from '../../db/postgresClient.js'
import { getApplicationByIdForUser } from '../../db/applicationsRepository.js'
import { getDocumentForUser } from '../../db/documentsRepository.js'
import { countAnalysesByUserSince, createAnalysis } from '../../db/analysesRepository.js'
import { countAiCallsSince } from '../../db/aiUsageRepository.js'
import { getAnalysisModel, runFitAnalysis } from './runAnalysis.js'

export class AnalysisError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'AnalysisError'
    this.status = status
  }
}

export const ANALYSIS_ERRORS = {
  notSetUp: "AI analysis isn't set up on this server yet.",
  applicationNotFound: 'Application not found.',
  cvNotFound: 'CV not found.',
  noJobAd: 'Add the job ad text to this application first.',
  noCvText: 'This CV has no text. Add it on My CV first.',
}

export function analysisCapFor({ isDemo = false } = {}) {
  return isDemo ? env.aiUsageCaps.demo.maxAnalysesPerUserPerDay : env.aiUsageCaps.maxAnalysesPerUserPerDay
}

export const defaultAnalysisDeps = {
  getAnalysisModel,
  getApplicationByIdForUser,
  getDocumentForUser,
  countAiCallsSince,
  countAnalysesByUserSince,
  runFitAnalysis,
  createAnalysis,
}

// Checks in order of cost: setup, ownership, inputs, caps, then the slow AI
// call. The result (succeeded or failed) is always saved. Known race, like the
// chat: two requests at the same moment can both pass the caps.
export async function startFitAnalysis({ userId, isDemo = false, applicationId, documentId }, deps = defaultAnalysisDeps) {
  const analysisModel = deps.getAnalysisModel()
  if (!analysisModel) throw new AnalysisError(503, ANALYSIS_ERRORS.notSetUp)

  const application = await deps.getApplicationByIdForUser(applicationId, userId)
  if (!application) throw new AnalysisError(404, ANALYSIS_ERRORS.applicationNotFound)
  const document = await deps.getDocumentForUser(documentId, userId)
  if (!document) throw new AnalysisError(404, ANALYSIS_ERRORS.cvNotFound)

  const jobAdText = application.job_posting.raw_text ?? ''
  const cvText = document.extracted_text ?? ''
  if (jobAdText.trim() === '') throw new AnalysisError(400, ANALYSIS_ERRORS.noJobAd)
  if (cvText.trim() === '') throw new AnalysisError(400, ANALYSIS_ERRORS.noCvText)

  const since = daysAgo(1)
  // 503, not 429: the whole site is out of AI for today.
  if ((await deps.countAiCallsSince(since)) >= env.aiUsageCaps.maxAiCallsPerDay) {
    throw new AnalysisError(503, GLOBAL_DAILY_AI_LIMIT_MESSAGE)
  }
  const cap = analysisCapFor({ isDemo })
  if ((await deps.countAnalysesByUserSince(userId, since)) >= cap) {
    throw new AnalysisError(429, `You've used your ${cap} fit analyses for today. Try again tomorrow.`)
  }

  const result = await deps.runFitAnalysis({ jobAdText, cvText }, analysisModel)
  const id = await deps.createAnalysis({ userId, applicationId, documentId, result })
  return { id, result }
}
