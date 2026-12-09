import { Router } from 'express'
import { getApplicationByIdForUser } from '../db/applicationsRepository.js'
import { listHelperRunsForApplication, listRecentHelperRunsForUser } from '../db/helperRunsRepository.js'
import {
  HelperError,
  HELPER_ERRORS,
  helperUsageFor,
  startHelperRun,
  toHelperRunSummary,
} from '../services/helpers/helperService.js'
import { HELPERS } from '../services/helpers/runHelper.js'
import { inputsHash } from '../services/analysis/pricing.js'
import { helperRunLimiter } from '../middleware/rateLimiters.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const router = Router()

function parseId(value) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

// isOutdated: the CV text, the job ad or the helper's prompt changed since it
// ran. A run of a helper no longer offered counts as out of date.
function toHelperRunDto(row, jobAdText) {
  const promptVersion = HELPERS[row.helper]?.promptVersion
  const current = promptVersion && inputsHash({ cvText: row.document_text ?? '', jobAdText, promptVersion })
  return {
    id: row.id,
    helper: row.helper,
    documentId: row.document_id,
    documentFileName: row.document_file_name,
    status: row.status,
    output: row.output,
    error: row.error,
    model: row.model,
    promptVersion: row.prompt_version,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    latencyMs: row.latency_ms,
    costUsd: Number(row.cost_usd),
    createdAt: row.created_at,
    isOutdated: row.inputs_hash !== current,
  }
}

async function listFor(applicationId, userId) {
  const application = await getApplicationByIdForUser(applicationId, userId)
  if (!application) return null
  const rows = await listHelperRunsForApplication(applicationId, userId)
  return rows.map((row) => toHelperRunDto(row, application.job_posting.raw_text ?? ''))
}

// The AI helpers page: the user's recent runs across applications, and how
// many of today's runs are used.
router.get(
  '/helper-runs',
  asyncHandler(async (req, res) => {
    const rows = await listRecentHelperRunsForUser(req.user.id)
    const usage = await helperUsageFor({ userId: req.user.id, isDemo: req.user.is_demo })
    res.json({ runs: rows.map(toHelperRunSummary), ...usage })
  }),
)

// Newest first, every helper together; the page picks each helper's latest.
router.get(
  '/applications/:id/helper-runs',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'Invalid application id.' })
    const runs = await listFor(id, req.user.id)
    if (!runs) return res.status(404).json({ error: HELPER_ERRORS.applicationNotFound })
    res.json(runs)
  }),
)

// 201 with the saved run, succeeded or failed: a failed one carries the
// message to show ("AI is busy, try again in a minute.").
router.post(
  '/applications/:id/helper-runs',
  helperRunLimiter,
  asyncHandler(async (req, res) => {
    const applicationId = parseId(req.params.id)
    if (!applicationId) return res.status(400).json({ error: 'Invalid application id.' })
    const documentId = parseId(req.body?.documentId)
    if (!documentId) return res.status(400).json({ error: 'Send the "documentId" of the CV to use.' })

    try {
      const { id } = await startHelperRun({
        userId: req.user.id,
        isDemo: req.user.is_demo,
        applicationId,
        documentId,
        helper: req.body?.helper,
      })
      const runs = await listFor(applicationId, req.user.id)
      res.status(201).json(runs.find((r) => r.id === id))
    } catch (error) {
      if (error instanceof HelperError) return res.status(error.status).json({ error: error.message })
      throw error
    }
  }),
)

export default router
