import { Router } from 'express'
import { getApplicationByIdForUser } from '../db/applicationsRepository.js'
import { listAnalysesForApplication } from '../db/analysesRepository.js'
import { AnalysisError, ANALYSIS_ERRORS, startFitAnalysis } from '../services/analysis/analysisService.js'
import { PROMPT_VERSION } from '../services/analysis/prompt.js'
import { inputsHash } from '../services/analysis/pricing.js'
import { analysisLimiter } from '../middleware/rateLimiters.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const router = Router()

function parseId(value) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

// isOutdated: the CV text, the job ad or the prompt changed since it ran.
function toAnalysisDto(row, jobAdText) {
  const current = inputsHash({ cvText: row.document_text ?? '', jobAdText, promptVersion: PROMPT_VERSION })
  return {
    id: row.id,
    documentId: row.document_id,
    documentFileName: row.document_file_name,
    status: row.status,
    report: row.report,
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
  const rows = await listAnalysesForApplication(applicationId, userId)
  return rows.map((row) => toAnalysisDto(row, application.job_posting.raw_text ?? ''))
}

// Newest first: the first one is the report to show.
router.get(
  '/applications/:id/analyses',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'Invalid application id.' })
    const analyses = await listFor(id, req.user.id)
    if (!analyses) return res.status(404).json({ error: ANALYSIS_ERRORS.applicationNotFound })
    res.json(analyses)
  }),
)

// 201 with the saved analysis, succeeded or failed: a failed one carries the
// message to show ("AI is busy, try again in a minute.").
router.post(
  '/applications/:id/analyses',
  analysisLimiter,
  asyncHandler(async (req, res) => {
    const applicationId = parseId(req.params.id)
    if (!applicationId) return res.status(400).json({ error: 'Invalid application id.' })
    const documentId = parseId(req.body?.documentId)
    if (!documentId) return res.status(400).json({ error: 'Send the "documentId" of the CV to compare.' })

    try {
      const { id } = await startFitAnalysis({ userId: req.user.id, isDemo: req.user.is_demo, applicationId, documentId })
      const analyses = await listFor(applicationId, req.user.id)
      res.status(201).json(analyses.find((a) => a.id === id))
    } catch (error) {
      if (error instanceof AnalysisError) return res.status(error.status).json({ error: error.message })
      throw error
    }
  }),
)

export default router
