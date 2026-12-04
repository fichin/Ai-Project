// Migration 0004: demo users. The cleanup job (a later step) will delete
// expired demo users, so the rules that keep real accounts off that list are
// tested here, against the real migration on real Postgres (PGlite).
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { compareSchemas, describeSchema, expectedSchemaFor, loadMigrations, migrate } from './migrator.js'

const TOMORROW = new Date(Date.now() + 24 * 60 * 60 * 1000)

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

function addUser(email, { isDemo, expiresAt } = {}) {
  return db.query('INSERT INTO users (email, name, is_demo, expires_at) VALUES ($1, $2, $3, $4) RETURNING *', [
    email,
    'Test',
    isDemo ?? false,
    expiresAt ?? null,
  ])
}

test('existing sign-up code keeps working: a user without the new columns is a real user that never expires', async () => {
  const { rows } = await db.query(`INSERT INTO users (email, name) VALUES ('ada@example.com', 'Ada') RETURNING is_demo, expires_at`)
  assert.deepEqual(rows, [{ is_demo: false, expires_at: null }])
})

test('a demo user with an expiry is accepted', async () => {
  const { rows } = await addUser('demo-1@demo.invalid', { isDemo: true, expiresAt: TOMORROW })
  assert.equal(rows[0].is_demo, true)
  assert.equal(rows[0].expires_at.toISOString(), TOMORROW.toISOString())
})

test('a demo user without an expiry is rejected: it would never be cleaned up', async () => {
  await assert.rejects(addUser('demo-2@demo.invalid', { isDemo: true }), /users_demo_expiry/)
})

// The other half of the rule. Without it, any UPDATE that sets expires_at on
// a real user would hand that account to the cleanup job.
test('a real user with an expiry is rejected: it must never be cleaned up', async () => {
  await assert.rejects(addUser('ada@example.com', { expiresAt: TOMORROW }), /users_demo_expiry/)
  const { rows } = await addUser('bob@example.com')
  await assert.rejects(db.query('UPDATE users SET expires_at = $1 WHERE id = $2', [TOMORROW, rows[0].id]), /users_demo_expiry/)
})

test('the cleanup query uses the partial index, which holds only demo users', async () => {
  const { rows } = await db.query(`SELECT indexdef FROM pg_indexes WHERE indexname = 'idx_users_demo_expires_at'`)
  assert.equal(rows.length, 1)
  assert.match(rows[0].indexdef, /\(expires_at\) WHERE is_demo$/)
})

test('the down file deletes demo users and returns the schema to exactly 0003', async () => {
  // Start from exactly 0004: later migrations have their own down files.
  await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await migrate(db, all.filter((m) => m.name <= '0004_demo_users.sql'))
  await addUser('ada@example.com')
  await addUser('demo-3@demo.invalid', { isDemo: true, expiresAt: TOMORROW })
  const down = await readFile(new URL('../../migrations/down/0004_demo_users.down.sql', import.meta.url), 'utf8')

  await db.exec(`BEGIN; ${down} DELETE FROM schema_migrations WHERE name = '0004_demo_users.sql'; COMMIT;`)

  const upTo0003 = all.filter((m) => m.name <= '0003_drop_dev_outbox_emails.sql')
  assert.deepEqual(compareSchemas(await expectedSchemaFor(upTo0003), await describeSchema(db)), { missing: [], unexpected: [] })
  const { rows } = await db.query('SELECT email FROM users')
  assert.deepEqual(rows, [{ email: 'ada@example.com' }], 'the real user stays, the demo user is gone')
})
