import { getPostgresPool } from './postgresClient.js'

// The one site-wide daily AI budget (env.aiUsageCaps.maxAiCallsPerDay), shared
// by the chat and the fit analyses: one count, so neither can spend the
// budget behind the other's back.

// An analysis counts once the model answered (tokens known). One Groq turned
// away (429) or that never connected spent nothing.
export const ANALYSIS_REACHED_THE_MODEL = 'input_tokens IS NOT NULL'

// Chat replies plus analyses that reached the model, for everyone.
export async function countAiCallsSince(since) {
  const { rows } = await getPostgresPool().query(
    `SELECT (SELECT count(*) FROM messages WHERE role = 'assistant' AND created_at >= $1)
          + (SELECT count(*) FROM analyses WHERE created_at >= $1 AND ${ANALYSIS_REACHED_THE_MODEL}) AS n`,
    [since],
  )
  return Number(rows[0].n)
}
