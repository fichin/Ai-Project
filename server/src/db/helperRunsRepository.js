import { getPostgresPool } from './postgresClient.js'
import { ANALYSIS_REACHED_THE_MODEL } from './aiUsageRepository.js'

// Every query filters on user_id too: an id from the URL is never enough.

export async function createHelperRun({ userId, applicationId, documentId, helper, result }) {
  const { rows } = await getPostgresPool().query(
    `INSERT INTO helper_runs (user_id, application_id, document_id, helper, status, output, error, model, prompt_version,
                              input_tokens, output_tokens, latency_ms, cost_usd, inputs_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     RETURNING id`,
    [
      userId,
      applicationId,
      documentId,
      helper,
      result.status,
      result.status === 'succeeded' ? JSON.stringify(result.output) : null,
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
// run is out of date (the text itself is not sent to the browser).
export async function listHelperRunsForApplication(applicationId, userId, { limit = 20 } = {}) {
  const { rows } = await getPostgresPool().query(
    `SELECT r.id, r.helper, r.document_id, d.file_name AS document_file_name, d.extracted_text AS document_text,
            r.status, r.output, r.error, r.model, r.prompt_version, r.input_tokens, r.output_tokens,
            r.latency_ms, r.cost_usd, r.inputs_hash, r.created_at
     FROM helper_runs r
     JOIN documents d ON d.id = r.document_id
     WHERE r.application_id = $1 AND r.user_id = $2
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT $3`,
    [applicationId, userId, limit],
  )
  return rows
}

// Runs of every helper together (one shared daily cap) that reached the
// model (it answered, so tokens are known): a Groq 429 spent nothing.
export async function countHelperRunsByUserSince(userId, since) {
  const { rows } = await getPostgresPool().query(
    `SELECT count(*)::int AS n FROM helper_runs
     WHERE user_id = $1 AND created_at >= $2 AND ${ANALYSIS_REACHED_THE_MODEL}`,
    [userId, since],
  )
  return rows[0].n
}

// The AI helpers page and the dashboard: the user's newest runs across all
// their applications, with the company and role they were for. No outputs:
// the drafts are read on each application's page.
export async function listRecentHelperRunsForUser(userId, { limit = 10 } = {}) {
  const { rows } = await getPostgresPool().query(
    `SELECT r.id, r.helper, r.status, r.created_at, r.application_id, p.company, p.title
     FROM helper_runs r
     JOIN applications a ON a.id = r.application_id AND a.user_id = r.user_id
     JOIN job_postings p ON p.id = a.job_posting_id
     WHERE r.user_id = $1
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT $2`,
    [userId, limit],
  )
  return rows
}
