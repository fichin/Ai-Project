import { getPostgresPool } from './postgresClient.js'

// The one site-wide daily AI budget (env.aiUsageCaps.maxAiCallsPerDay), shared
// by the chat, the fit analyses and the AI helpers: one count, so none of them
// can spend the budget behind the others' back.

// An analysis or a helper run counts once the model answered (tokens known).
// One Groq turned away (429) or that never connected spent nothing.
export const ANALYSIS_REACHED_THE_MODEL = 'input_tokens IS NOT NULL'

// Chat replies plus analyses and helper runs that reached the model, for everyone.
export async function countAiCallsSince(since) {
  const { rows } = await getPostgresPool().query(
    `SELECT (SELECT count(*) FROM messages WHERE role = 'assistant' AND created_at >= $1)
          + (SELECT count(*) FROM analyses WHERE created_at >= $1 AND ${ANALYSIS_REACHED_THE_MODEL})
          + (SELECT count(*) FROM helper_runs WHERE created_at >= $1 AND ${ANALYSIS_REACHED_THE_MODEL}) AS n`,
    [since],
  )
  return Number(rows[0].n)
}
