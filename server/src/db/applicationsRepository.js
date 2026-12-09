import { getPostgresPool, withTransaction } from './postgresClient.js'
import { createJobPosting } from './jobPostingsRepository.js'

// Same list as the CHECKs in migration 0005.
export const APPLICATION_STATUSES = ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn']

// raw_text (the pasted job ad, can be long) is left out of lists and only
// sent with a single application.
const COLUMNS = `
  a.id, a.status, a.applied_at, a.next_action_at, a.notes, a.created_at, a.updated_at,
  p.id AS posting_id, p.company, p.title, p.url, p.location, p.seniority`

function toApplication(row) {
  const { posting_id, company, title, url, location, seniority, raw_text, ...application } = row
  const jobPosting = { id: posting_id, company, title, url, location, seniority }
  if (raw_text !== undefined) jobPosting.raw_text = raw_text
  return { ...application, job_posting: jobPosting }
}

// Moving to "applied" without a date means "I applied just now".
function appliedAtFor(status, appliedAt, currentAppliedAt = null) {
  if (appliedAt !== undefined) return appliedAt
  if (status === 'applied' && currentAppliedAt === null) return new Date()
  return currentAppliedAt
}

async function insertEvent(db, applicationId, fromStatus, toStatus) {
  await db.query('INSERT INTO application_events (application_id, from_status, to_status) VALUES ($1, $2, $3)', [
    applicationId,
    fromStatus,
    toStatus,
  ])
}

export async function listApplicationsByUser(userId, { status } = {}) {
  const params = [userId]
  let where = 'a.user_id = $1'
  if (status) {
    params.push(status)
    where += ' AND a.status = $2'
  }
  const { rows } = await getPostgresPool().query(
    `SELECT ${COLUMNS}
     FROM applications a
     JOIN job_postings p ON p.id = a.job_posting_id
     WHERE ${where}
     ORDER BY a.updated_at DESC, a.id DESC`,
    params,
  )
  return rows.map(toApplication)
}

// With the full job ad and the history, oldest event first.
export async function getApplicationByIdForUser(id, userId, db = getPostgresPool()) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS}, p.raw_text
     FROM applications a
     JOIN job_postings p ON p.id = a.job_posting_id
     WHERE a.id = $1 AND a.user_id = $2`,
    [id, userId],
  )
  if (!rows[0]) return null

  // In the order the rows were written (the id), not by created_at: now() is
  // when a transaction started, so of two status changes at once, the one
  // that waited for the row lock can carry the earlier time. Status changes
  // are written one at a time under that lock, so the ids follow the chain.
  const events = await db.query(
    `SELECT id, from_status, to_status, created_at
     FROM application_events
     WHERE application_id = $1
     ORDER BY id`,
    [id],
  )
  return { ...toApplication(rows[0]), events: events.rows }
}

// The posting, the application and its first event, all or nothing.
export async function createApplication(userId, { posting, status = 'saved', appliedAt, nextActionAt, notes }) {
  return withTransaction(async (client) => {
    const { id: postingId } = await createJobPosting(userId, posting, client)
    const { rows } = await client.query(
      `INSERT INTO applications (user_id, job_posting_id, status, applied_at, next_action_at, notes)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [userId, postingId, status, appliedAtFor(status, appliedAt), nextActionAt ?? null, notes ?? null],
    )
    await insertEvent(client, rows[0].id, null, status)
    return getApplicationByIdForUser(rows[0].id, userId, client)
  })
}

// undefined keeps a field, null clears it. A status change and its event are
// written in one transaction, so the history always ends at the current status.
export async function updateApplication(id, userId, fields) {
  return withTransaction(async (client) => {
    // FOR UPDATE: a second change to this row waits here until this one
    // commits, then reads the new status. Without it both read the same old
    // status and the history skips a step.
    const { rows } = await client.query(
      'SELECT status, applied_at, next_action_at, notes FROM applications WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [id, userId],
    )
    const current = rows[0]
    if (!current) return null

    const status = fields.status ?? current.status
    const appliedAt =
      status === current.status && fields.appliedAt === undefined
        ? current.applied_at
        : appliedAtFor(status, fields.appliedAt, current.applied_at)
    const nextActionAt = fields.nextActionAt !== undefined ? fields.nextActionAt : current.next_action_at
    const notes = fields.notes !== undefined ? fields.notes : current.notes

    await client.query(
      `UPDATE applications
       SET status = $1, applied_at = $2, next_action_at = $3, notes = $4, updated_at = now()
       WHERE id = $5 AND user_id = $6`,
      [status, appliedAt, nextActionAt, notes, id, userId],
    )
    // Saving the same status again is not a change, so it isn't history.
    if (status !== current.status) await insertEvent(client, id, current.status, status)

    return getApplicationByIdForUser(id, userId, client)
  })
}

// For the demo cap. To delete an application, delete its job posting
// (jobPostingsRepository): the cascade removes the application and its history.
export async function countApplicationsByUser(userId) {
  const { rows } = await getPostgresPool().query('SELECT count(*)::int AS n FROM applications WHERE user_id = $1', [userId])
  return rows[0].n
}
