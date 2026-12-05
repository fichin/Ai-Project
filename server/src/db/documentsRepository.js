import { getPostgresPool } from './postgresClient.js'

// Every query filters on user_id too: an id from the URL is never enough.

// The list leaves out the text (up to 50,000 characters each) and only says
// how long it is; one document comes with its text.
export async function listDocumentsByUser(userId) {
  const { rows } = await getPostgresPool().query(
    `SELECT id, kind, file_name, size_bytes, storage_key IS NOT NULL AS has_file,
            char_length(extracted_text) AS text_length, created_at, updated_at
     FROM documents WHERE user_id = $1
     ORDER BY created_at DESC, id DESC`,
    [userId],
  )
  return rows
}

export async function getDocumentForUser(id, userId) {
  const { rows } = await getPostgresPool().query(
    `SELECT id, kind, file_name, size_bytes, storage_key, storage_key IS NOT NULL AS has_file,
            extracted_text, char_length(extracted_text) AS text_length, created_at, updated_at
     FROM documents WHERE id = $1 AND user_id = $2`,
    [id, userId],
  )
  return rows[0] ?? null
}

export async function countDocumentsByUser(userId) {
  const { rows } = await getPostgresPool().query('SELECT count(*)::int AS n FROM documents WHERE user_id = $1', [userId])
  return rows[0].n
}

export async function createDocument(userId, { fileName, sizeBytes, storageKey, extractedText }) {
  const { rows } = await getPostgresPool().query(
    `INSERT INTO documents (user_id, file_name, size_bytes, storage_key, extracted_text)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [userId, fileName, sizeBytes, storageKey, extractedText],
  )
  return getDocumentForUser(rows[0].id, userId)
}

export async function updateDocumentText(id, userId, extractedText) {
  const { rowCount } = await getPostgresPool().query(
    'UPDATE documents SET extracted_text = $1, updated_at = now() WHERE id = $2 AND user_id = $3',
    [extractedText, id, userId],
  )
  return rowCount > 0 ? getDocumentForUser(id, userId) : null
}

// Returns the deleted row's storage key (null for a text-only document), or
// undefined when there was no such document for this user.
export async function deleteDocumentForUser(id, userId) {
  const { rows } = await getPostgresPool().query(
    'DELETE FROM documents WHERE id = $1 AND user_id = $2 RETURNING storage_key',
    [id, userId],
  )
  return rows[0] ? rows[0].storage_key : undefined
}
