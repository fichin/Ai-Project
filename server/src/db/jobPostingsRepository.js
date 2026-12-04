import { getPostgresPool } from './postgresClient.js'

export const SENIORITIES = ['intern', 'junior', 'mid', 'senior', 'lead']

// Every query filters on user_id too: a posting id from the URL is never
// enough on its own.

// `db` is the pool, or a transaction's client when the posting is created
// together with its application (see applicationsRepository).
export async function createJobPosting(userId, fields, db = getPostgresPool()) {
  const { company, title, url, rawText, location, seniority } = fields
  const { rows } = await db.query(
    `INSERT INTO job_postings (user_id, company, title, url, raw_text, location, seniority)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [userId, company, title, url ?? null, rawText ?? null, location ?? null, seniority ?? null],
  )
  return rows[0]
}

export async function getJobPostingByIdForUser(id, userId) {
  const { rows } = await getPostgresPool().query('SELECT * FROM job_postings WHERE id = $1 AND user_id = $2', [
    id,
    userId,
  ])
  return rows[0] ?? null
}

// undefined keeps a field, null clears it (company and title can't be null:
// the route refuses that, and the database would too).
export async function updateJobPosting(id, userId, fields) {
  const current = await getJobPostingByIdForUser(id, userId)
  if (!current) return null

  const pick = (key, column) => (fields[key] !== undefined ? fields[key] : current[column])
  const { rows } = await getPostgresPool().query(
    `UPDATE job_postings
     SET company = $1, title = $2, url = $3, raw_text = $4, location = $5, seniority = $6, updated_at = now()
     WHERE id = $7 AND user_id = $8
     RETURNING *`,
    [
      pick('company', 'company'),
      pick('title', 'title'),
      pick('url', 'url'),
      pick('rawText', 'raw_text'),
      pick('location', 'location'),
      pick('seniority', 'seniority'),
      id,
      userId,
    ],
  )
  return rows[0] ?? null
}

// Also deletes its application and that application's history (cascade).
export async function deleteJobPosting(id, userId) {
  const result = await getPostgresPool().query('DELETE FROM job_postings WHERE id = $1 AND user_id = $2', [id, userId])
  return result.rowCount > 0
}
