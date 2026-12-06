// Migration 0006: documents (uploaded CVs). Every rule the table enforces is
// tested here against the real migration, so an upload route bug can't get
// past it.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { compareSchemas, describeSchema, expectedSchemaFor, loadMigrations, migrate } from './migrator.js'

const FIVE_MB = 5 * 1024 * 1024

let db
let all

before(async () => {
  db = new PGlite()
  all = await loadMigrations()
})

after(async () => {
  await db.close()
})

beforeEach(async () => {
  await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await migrate(db, all)
})

async function addUser(email = 'ada@example.com') {
  const { rows } = await db.query('INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id', [email, 'Ada'])
  return rows[0].id
}

let keyCounter = 0
function fileFields(overrides = {}) {
  keyCounter += 1
  return { file_name: 'cv.pdf', size_bytes: 1200, storage_key: `users/1/key-${keyCounter}.pdf`, ...overrides }
}

async function addDocument(userId, fields = {}) {
  const columns = ['user_id', ...Object.keys(fields)]
  const values = [userId, ...Object.values(fields)]
  const placeholders = values.map((_, i) => `$${i + 1}`)
  const { rows } = await db.query(
    `INSERT INTO documents (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
    values,
  )
  return rows[0]
}

test('a text-only document (the demo sample CV): no file fields, kind cv, empty text by default', async () => {
  const row = await addDocument(await addUser())
  assert.equal(row.kind, 'cv')
  assert.equal(row.extracted_text, '')
  assert.equal(row.storage_key, null)
  assert.ok(row.created_at instanceof Date && row.updated_at instanceof Date)
})

test('a document with a stored file has its name, size and key', async () => {
  const row = await addDocument(await addUser(), { ...fileFields(), extracted_text: 'Ada Lovelace, frontend developer' })
  assert.equal(row.file_name, 'cv.pdf')
  assert.equal(row.size_bytes, 1200)
})

test('the file fields go together: a key without a name, or a name without a key, is refused', async () => {
  const ada = await addUser()
  await assert.rejects(addDocument(ada, { storage_key: 'users/1/a.pdf' }), /documents_file_fields_together/)
  await assert.rejects(addDocument(ada, { file_name: 'cv.pdf', size_bytes: 10 }), /documents_file_fields_together/)
})

test('size: from 1 byte up to exactly 5 MB', async () => {
  const ada = await addUser()
  await addDocument(ada, fileFields({ size_bytes: FIVE_MB }))
  await assert.rejects(addDocument(ada, fileFields({ size_bytes: FIVE_MB + 1 })), /documents_size_bytes_check/)
  await assert.rejects(addDocument(ada, fileFields({ size_bytes: 0 })), /documents_size_bytes_check/)
})

test('the file name is 1 to 255 characters', async () => {
  const ada = await addUser()
  await assert.rejects(addDocument(ada, fileFields({ file_name: '' })), /documents_file_name_check/)
  await assert.rejects(addDocument(ada, fileFields({ file_name: 'x'.repeat(256) })), /documents_file_name_check/)
})

test('only known kinds', async () => {
  await assert.rejects(addDocument(await addUser(), { kind: 'photo' }), /documents_kind_check/)
})

test('two documents can never point at the same stored file', async () => {
  const ada = await addUser()
  await addDocument(ada, fileFields({ storage_key: 'users/1/same.pdf' }))
  await assert.rejects(addDocument(ada, fileFields({ storage_key: 'users/1/same.pdf' })), /documents_storage_key_key/)
})

// Every user table cascades. Without it, deleting a user who has a document
// fails, and the hourly demo cleanup (one DELETE for all expired demo users)
// would delete nobody once every demo user has a sample CV.
test('deleting a user deletes their documents too', async () => {
  const ada = await addUser('ada@example.com')
  const bob = await addUser('bob@example.com')
  await addDocument(ada, fileFields())
  await addDocument(ada)
  await addDocument(bob)

  await db.query('DELETE FROM users WHERE id = $1', [ada])

  const { rows } = await db.query('SELECT user_id FROM documents')
  assert.deepEqual(rows, [{ user_id: bob }], "only Bob's document is left")
})

test('the demo cleanup still deletes expired demo users who have a document', async () => {
  const { rows } = await db.query(
    `INSERT INTO users (email, name, is_demo, expires_at)
     VALUES ('demo-1@demo.invalid', 'Demo', true, now() - interval '1 minute') RETURNING id`,
  )
  await addDocument(rows[0].id, { extracted_text: 'Sample CV' })

  const result = await db.query('DELETE FROM users WHERE is_demo AND expires_at <= now()')

  assert.equal(result.affectedRows ?? result.rowCount, 1)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM documents')).rows[0].n, 0)
})

test('the index serves "my documents, newest first"', async () => {
  const { rows } = await db.query(`SELECT indexdef FROM pg_indexes WHERE indexname = 'idx_documents_user_id_created_at'`)
  assert.match(rows[0].indexdef, /\(user_id, created_at DESC\)$/)
})

test('the down file returns the schema to exactly 0005 and keeps the users', async () => {
  // Start from exactly 0006: later migrations have their own down files.
  await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await migrate(db, all.filter((m) => m.name <= '0006_documents.sql'))
  await addDocument(await addUser(), fileFields())
  const down = await readFile(new URL('../../migrations/down/0006_documents.down.sql', import.meta.url), 'utf8')

  await db.exec(`BEGIN; ${down} DELETE FROM schema_migrations WHERE name = '0006_documents.sql'; COMMIT;`)

  const upTo0005 = all.filter((m) => m.name <= '0005_applications.sql')
  assert.deepEqual(compareSchemas(await expectedSchemaFor(upTo0005), await describeSchema(db)), { missing: [], unexpected: [] })
  const { rows } = await db.query('SELECT count(*)::int AS n FROM users')
  assert.equal(rows[0].n, 1)
})
