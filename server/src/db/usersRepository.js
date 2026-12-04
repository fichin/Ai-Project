import { getPostgresPool } from './postgresClient.js'

export async function getUserByEmail(email) {
  const { rows } = await getPostgresPool().query('SELECT * FROM users WHERE email = $1', [email])
  return rows[0] ?? null
}

export async function getUserById(id) {
  const { rows } = await getPostgresPool().query('SELECT * FROM users WHERE id = $1', [id])
  return rows[0] ?? null
}

export async function createUser({ email, name, passwordHash }) {
  const pool = getPostgresPool()
  const { rows } = await pool.query(
    'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id',
    [email, name, passwordHash],
  )

  return getUserById(rows[0].id)
}

// A demo visitor: no password (nobody can log in as them; the session from
// POST /api/demo is the only way in), verified because no email is ever sent
// to a .invalid address. db: the transaction that also seeds their data.
export async function createDemoUser(db, { email, expiresAt }) {
  const { rows } = await db.query(
    `INSERT INTO users (email, name, email_verified_at, is_demo, expires_at)
     VALUES ($1, 'Demo visitor', now(), true, $2)
     RETURNING *`,
    [email, expiresAt],
  )
  return rows[0]
}

// Only accounts that haven't expired hold a slot: an expired one the hourly
// cleanup hasn't deleted yet can't sign in any more (see getSessionUser).
// nextExpiry: when the next slot frees up, for the Retry-After header.
export async function countLiveDemoUsers(db) {
  const { rows } = await db.query(
    `SELECT count(*)::int AS count, min(expires_at) AS next_expiry
     FROM users
     WHERE is_demo AND expires_at > now()`,
  )
  return { count: rows[0].count, nextExpiry: rows[0].next_expiry }
}

// is_demo as well as the expiry, even though the users_demo_expiry CHECK
// already keeps real users from having an expiry: a query that deletes
// accounts should say on its own which accounts it may delete.
// ON DELETE CASCADE removes everything they own (sessions, projects, agents,
// conversations and their messages, activity, notifications, preferences).
export async function deleteExpiredDemoUsers(db = getPostgresPool()) {
  const { rowCount } = await db.query('DELETE FROM users WHERE is_demo AND expires_at <= now()')
  return rowCount
}

export async function updateUserPassword(userId, passwordHash) {
  await getPostgresPool().query(
    `UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2`,
    [passwordHash, userId],
  )
}

// Partial update: only the fields present in `fields` are changed, the rest
// keep their current value (same merge pattern as projectsRepository).
export async function updateUserProfile(userId, fields) {
  const current = await getUserById(userId)
  if (!current) {
    return null
  }

  const name = fields.name ?? current.name
  const avatarId = fields.avatarId !== undefined ? fields.avatarId : current.avatar_id

  await getPostgresPool().query(
    `UPDATE users SET name = $1, avatar_id = $2, updated_at = now() WHERE id = $3`,
    [name, avatarId, userId],
  )

  return getUserById(userId)
}

export async function markEmailVerified(userId) {
  await getPostgresPool().query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [userId])
}
