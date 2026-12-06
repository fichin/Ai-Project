import { getPostgresPool } from './postgresClient.js'
import { ANALYSIS_REACHED_THE_MODEL } from './aiUsageRepository.js'

// Every query filters on user_id too: an id from the URL is never enough.

export async function createAnalysis({ userId, applicationId, documentId, result }) {
  const { rows } = await getPostgresPool().query(
    `INSERT INTO analyses (user_id, application_id, document_id, status, report, error, model, prompt_version,
                           input_tokens, output_tokens, latency_ms, cost_usd, inputs_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING id`,
    [
      userId,
      applicationId,
      documentId,
      result.status,
      result.status === 'succeeded' ? JSON.stringify(result.report) : null,
      result.status === 'failed' ? result.error : null,
      result.model,
      result.promptVersion,
      result.inputTokens,
      result.outputTokens,
      result.latencyMs,
      result.costUsd,
      result.inputsHash,
    ],
  )
  return rows[0].id
}

// Newest first, with the CV's current text so the route can tell whether a
// report is out of date (the text itself is not sent to the browser).
export async function listAnalysesForApplication(applicationId, userId, { limit = 10 } = {}) {
  const { rows } = await getPostgresPool().query(
    `SELECT a.id, a.document_id, d.file_name AS document_file_name, d.extracted_text AS document_text,
            a.status, a.report, a.error, a.model, a.prompt_version, a.input_tokens, a.output_tokens,
            a.latency_ms, a.cost_usd, a.inputs_hash, a.created_at
     FROM analyses a
     JOIN documents d ON d.id = a.document_id
     WHERE a.application_id = $1 AND a.user_id = $2
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT $3`,
    [applicationId, userId, limit],
  )
  return rows
}

// Analyses that reached the model (it answered, so tokens are known). A call
// Groq turned away (429) or that never connected spent nothing, so it doesn't
// use up a user's daily analyses. Same rule as the site-wide count.
export async function countAnalysesByUserSince(userId, since) {
  const { rows } = await getPostgresPool().query(
    `SELECT count(*)::int AS n FROM analyses WHERE user_id = $1 AND created_at >= $2 AND ${ANALYSIS_REACHED_THE_MODEL}`,
    [userId, since],
  )
  return rows[0].n
}
