import { env } from '../../config/env.js'
import { GLOBAL_DAILY_AI_LIMIT_MESSAGE } from '../../config/chat.js'
import { daysAgo } from '../../db/postgresClient.js'
import { getApplicationByIdForUser } from '../../db/applicationsRepository.js'
import { getDocumentForUser } from '../../db/documentsRepository.js'
import { countHelperRunsByUserSince, createHelperRun } from '../../db/helperRunsRepository.js'
import { countAiCallsSince } from '../../db/aiUsageRepository.js'
import { HELPERS, getHelperModel, isAvailableHelper, runHelper } from './runHelper.js'

export class HelperError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'HelperError'
    this.status = status
  }
}

export const HELPER_ERRORS = {
  unknownHelper: `Choose a helper: ${Object.keys(HELPERS).map((kind) => `"${kind}"`).join(' or ')}.`,
  notSetUp: "AI helpers aren't set up on this server yet.",
  applicationNotFound: 'Application not found.',
  cvNotFound: 'CV not found.',
  noJobAd: 'Add the job ad text to this application first.',
  noCvText: 'This CV has no text. Add it on My CV first.',
}

// One daily cap shared by all the helpers, separate from the fit check's.
export function helperCapFor({ isDemo = false } = {}) {
  return isDemo ? env.aiUsageCaps.demo.maxHelperRunsPerUserPerDay : env.aiUsageCaps.maxHelperRunsPerUserPerDay
}

export const defaultHelperDeps = {
  getHelperModel,
  getApplicationByIdForUser,
  getDocumentForUser,
  countAiCallsSince,
  countHelperRunsByUserSince,
  runHelper,
  createHelperRun,
}

// Same order as the fit check: which helper, setup, ownership, inputs, caps,
// then the slow AI call. The result (succeeded or failed) is always saved.
// Known race, like the chat: two requests at once can both pass the caps.
export async function startHelperRun({ userId, isDemo = false, applicationId, documentId, helper }, deps = defaultHelperDeps) {
  if (!isAvailableHelper(helper)) throw new HelperError(400, HELPER_ERRORS.unknownHelper)
  const helperModel = deps.getHelperModel(helper)
  if (!helperModel) throw new HelperError(503, HELPER_ERRORS.notSetUp)

  const application = await deps.getApplicationByIdForUser(applicationId, userId)
  if (!application) throw new HelperError(404, HELPER_ERRORS.applicationNotFound)
  const document = await deps.getDocumentForUser(documentId, userId)
  if (!document) throw new HelperError(404, HELPER_ERRORS.cvNotFound)

  const jobAdText = application.job_posting.raw_text ?? ''
  const cvText = document.extracted_text ?? ''
  if (jobAdText.trim() === '') throw new HelperError(400, HELPER_ERRORS.noJobAd)
  if (cvText.trim() === '') throw new HelperError(400, HELPER_ERRORS.noCvText)

  const since = daysAgo(1)
  // 503, not 429: the whole site is out of AI for today.
  if ((await deps.countAiCallsSince(since)) >= env.aiUsageCaps.maxAiCallsPerDay) {
    throw new HelperError(503, GLOBAL_DAILY_AI_LIMIT_MESSAGE)
  }
  const cap = helperCapFor({ isDemo })
  if ((await deps.countHelperRunsByUserSince(userId, since)) >= cap) {
    throw new HelperError(429, `You've used your ${cap} AI helper runs for today. Try again tomorrow.`)
  }

  const result = await deps.runHelper(helper, { jobAdText, cvText }, helperModel)
  const id = await deps.createHelperRun({ userId, applicationId, documentId, helper, result })
  return { id, result }
}
