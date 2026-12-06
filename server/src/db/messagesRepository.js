import { getPostgresPool } from './postgresClient.js'

export async function listMessagesByConversation(conversationId) {
  const { rows } = await getPostgresPool().query(
    'SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC, id ASC',
    [conversationId],
  )
  return rows
}

// Counts assistant replies specifically (not total messages) — used to
// enforce MAX_ASSISTANT_MESSAGES_PER_CONVERSATION (see config/chat.js),
// since that's what actually consumes the AI provider's quota.
export async function countAssistantMessages(conversationId) {
  const { rows } = await getPostgresPool().query(
    "SELECT COUNT(*)::int AS count FROM messages WHERE conversation_id = $1 AND role = 'assistant'",
    [conversationId],
  )
  return rows[0].count
}

// Used to enforce MAX_AI_MESSAGES_PER_USER_PER_DAY (see config/env.js
// aiUsageCaps) — joins out to conversations since messages themselves
// aren't tagged with a user id, only the conversation they belong to.
export async function countAssistantMessagesByUserSince(userId, since) {
  const { rows } = await getPostgresPool().query(
    `SELECT COUNT(*)::int AS count
     FROM messages m
     JOIN conversations c ON c.id = m.conversation_id
     WHERE c.user_id = $1 AND m.role = 'assistant' AND m.created_at >= $2`,
    [userId, since],
  )
  return rows[0].count
}

// MAX_AI_CALLS_PER_DAY, the site-wide budget, is counted in
// aiUsageRepository.js: chat replies plus fit analyses.

// `db` is the pool by default, or a transaction client from withTransaction.
export async function createMessage(conversationId, role, content, db = getPostgresPool()) {
  const { rows } = await db.query(
    'INSERT INTO messages (conversation_id, role, content) VALUES ($1, $2, $3) RETURNING *',
    [conversationId, role, content],
  )
  return rows[0]
}
