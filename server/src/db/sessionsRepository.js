import { randomBytes, createHash } from 'node:crypto'
import { getPostgresPool } from './postgresClient.js'
import { SESSION_TTL_DAYS } from '../config/auth.js'

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

// The raw token goes in the cookie; only its hash is stored, so reading the
// sessions table alone never yields a usable session.
// db: a transaction client, when the session must be created together with
// its user. expiresAt: an earlier end than the usual 30 days (demo accounts).
export async function createSession(userId, { db = getPostgresPool(), expiresAt = null } = {}) {
  const token = randomBytes(32).toString('hex')
  const tokenHash = hashToken(token)

  await db.query(
    `INSERT INTO sessions (id, user_id, expires_at)
     VALUES ($1, $2, COALESCE($3, now() + make_interval(days => $4)))`,
    [tokenHash, userId, expiresAt, SESSION_TTL_DAYS],
  )

  return token
}

export async function getSessionUser(token) {
  if (!token) {
    return null
  }

  const tokenHash = hashToken(token)
  // An expired demo account is signed out on the minute, not whenever the
  // hourly cleanup job happens to delete it. Real users never expire (the
  // users_demo_expiry CHECK), so for them this is always true.
  const { rows } = await getPostgresPool().query(
    `SELECT u.id, u.email, u.name, u.email_verified_at, u.avatar_id, u.is_demo, u.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > now()
       AND (u.expires_at IS NULL OR u.expires_at > now())`,
    [tokenHash],
  )
  return rows[0] ?? null
}

export async function deleteSession(token) {
  if (!token) {
    return
  }

  await getPostgresPool().query('DELETE FROM sessions WHERE id = $1', [hashToken(token)])
}

// Used after a password reset so any other logged-in sessions are forced to
// log in again with the new password.
export async function deleteSessionsForUser(userId) {
  await getPostgresPool().query('DELETE FROM sessions WHERE user_id = $1', [userId])
}
