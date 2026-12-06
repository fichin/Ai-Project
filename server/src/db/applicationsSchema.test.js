// Migration 0005: job postings, applications and their append-only history.
// Every rule the database enforces is tested here against the real migration,
// so a route bug can't get past it.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { compareSchemas, describeSchema, expectedSchemaFor, loadMigrations, migrate } from './migrator.js'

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

async function one(sql, params) {
  const { rows } = await db.query(sql, params)
  return rows[0]
}

async function addUser(email) {
  return (await one('INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id', [email, 'Test'])).id
}

async function addPosting(userId, fields = {}) {
  const { company = 'Acme', title = 'Junior Frontend Developer', seniority = null } = fields
  return (
    await one('INSERT INTO job_postings (user_id, company, title, seniority) VALUES ($1, $2, $3, $4) RETURNING id', [
      userId,
      company,
      title,
      seniority,
    ])
  ).id
}

async function addApplication(userId, postingId, status = 'saved') {
  return (
    await one('INSERT INTO applications (user_id, job_posting_id, status) VALUES ($1, $2, $3) RETURNING id', [
      userId,
      postingId,
      status,
    ])
  ).id
}

async function addEvent(applicationId, fromStatus, toStatus) {
  return (
    await one('INSERT INTO application_events (application_id, from_status, to_status) VALUES ($1, $2, $3) RETURNING id', [
      applicationId,
      fromStatus,
      toStatus,
    ])
  ).id
}

async function count(table) {
  return (await one(`SELECT count(*)::int AS n FROM ${table}`)).n
}

test('a posting can exist without an application (saved from a job alert later)', async () => {
  const ada = await addUser('ada@example.com')
  await addPosting(ada)
  assert.equal(await count('job_postings'), 1)
  assert.equal(await count('applications'), 0)
})

test('a new application starts as "saved", with timestamps set', async () => {
  const ada = await addUser('ada@example.com')
  // No status column at all: the database default must fill it in.
  const row = await one(
    'INSERT INTO applications (user_id, job_posting_id) VALUES ($1, $2) RETURNING status, created_at, updated_at',
    [ada, await addPosting(ada)],
  )
  assert.equal(row.status, 'saved')
  assert.ok(row.created_at instanceof Date && row.updated_at instanceof Date)
})

test('a posting needs a non-empty company and title, and a known seniority', async () => {
  const ada = await addUser('ada@example.com')
  await assert.rejects(addPosting(ada, { company: '' }), /job_postings_company_check/)
  await assert.rejects(addPosting(ada, { title: '' }), /job_postings_title_check/)
  await assert.rejects(addPosting(ada, { seniority: 'wizard' }), /job_postings_seniority_check/)
  await addPosting(ada, { seniority: 'junior' })
})

test('an application status must be one of the six', async () => {
  const ada = await addUser('ada@example.com')
  await assert.rejects(addApplication(ada, await addPosting(ada), 'ghosted'), /applications_status_check/)
})

test('one application per posting', async () => {
  const ada = await addUser('ada@example.com')
  const posting = await addPosting(ada)
  await addApplication(ada, posting)
  await assert.rejects(addApplication(ada, posting), /applications_job_posting_id_key/)
})

// The composite foreign key: even a route that forgets its ownership check
// can't link Bob's application to Ada's posting.
test("an application can't point at another user's posting", async () => {
  const ada = await addUser('ada@example.com')
  const bob = await addUser('bob@example.com')
  const adasPosting = await addPosting(ada)

  await assert.rejects(addApplication(bob, adasPosting), /applications_posting_same_user/)

  const bobsApplication = await addApplication(bob, await addPosting(bob))
  await assert.rejects(
    db.query('UPDATE applications SET job_posting_id = $1 WHERE id = $2', [adasPosting, bobsApplication]),
    /applications_posting_same_user/,
  )
})

test('an event must be a real change; the first one has no from_status', async () => {
  const ada = await addUser('ada@example.com')
  const application = await addApplication(ada, await addPosting(ada))
  await addEvent(application, null, 'saved')
  await addEvent(application, 'saved', 'applied')
  await assert.rejects(addEvent(application, 'applied', 'applied'), /application_events_is_a_change/)
  await assert.rejects(addEvent(application, 'applied', 'hired'), /application_events_to_status_check/)
})

test('events are append-only: an UPDATE is refused', async () => {
  const ada = await addUser('ada@example.com')
  const application = await addApplication(ada, await addPosting(ada))
  const event = await addEvent(application, null, 'saved')

  await assert.rejects(
    db.query(`UPDATE application_events SET to_status = 'offer' WHERE id = $1`, [event]),
    /application_events is append-only \(UPDATE refused\)/,
  )
  assert.equal((await one('SELECT to_status FROM application_events WHERE id = $1', [event])).to_status, 'saved')
})

// Rewriting history by deleting the awkward rows is still rewriting history.
test('events are append-only: a direct DELETE is refused too', async () => {
  const ada = await addUser('ada@example.com')
  const application = await addApplication(ada, await addPosting(ada))
  const event = await addEvent(application, null, 'saved')

  await assert.rejects(
    db.query('DELETE FROM application_events WHERE id = $1', [event]),
    /application_events is append-only \(DELETE refused\)/,
  )
  assert.equal(await count('application_events'), 1)
})

test('deleting an application deletes its history; deleting a user deletes everything', async () => {
  const ada = await addUser('ada@example.com')
  const first = await addApplication(ada, await addPosting(ada))
  await addEvent(first, null, 'saved')
  const second = await addApplication(ada, await addPosting(ada))
  await addEvent(second, null, 'saved')

  await db.query('DELETE FROM applications WHERE id = $1', [first])
  assert.equal(await count('application_events'), 1)

  await db.query('DELETE FROM users WHERE id = $1', [ada])
  assert.equal(await count('job_postings'), 0)
  assert.equal(await count('applications'), 0)
  assert.equal(await count('application_events'), 0)
})

test('deleting a posting deletes its application', async () => {
  const ada = await addUser('ada@example.com')
  const posting = await addPosting(ada)
  await addEvent(await addApplication(ada, posting), null, 'saved')

  await db.query('DELETE FROM job_postings WHERE id = $1', [posting])
  assert.equal(await count('applications'), 0)
  assert.equal(await count('application_events'), 0)
})

test('the indexes match the queries they are for', async () => {
  const { rows } = await db.query(`
    SELECT indexname, indexdef FROM pg_indexes
    WHERE tablename IN ('job_postings', 'applications', 'application_events') AND indexname LIKE 'idx_%'
    ORDER BY indexname`)
  const defs = Object.fromEntries(rows.map((r) => [r.indexname, r.indexdef]))
  assert.match(defs.idx_application_events_application_id, /\(application_id, created_at\)$/)
  assert.match(defs.idx_applications_user_id_status, /\(user_id, status\)$/)
  assert.match(defs.idx_applications_user_id_next_action_at, /\(user_id, next_action_at\) WHERE \(next_action_at IS NOT NULL\)$/)
  assert.match(defs.idx_job_postings_user_id, /\(user_id\)$/)
})

test('the drift check notices a dropped trigger or a function body changed by hand', async () => {
  const expected = await expectedSchemaFor(all)
  assert.deepEqual(compareSchemas(expected, await describeSchema(db)), { missing: [], unexpected: [] })

  await db.exec(`CREATE OR REPLACE FUNCTION application_events_append_only() RETURNS trigger
    LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$`)
  const changed = compareSchemas(expected, await describeSchema(db))
  assert.equal(changed.missing.length, 1)
  assert.match(changed.missing[0], /^trigger application_events\.application_events_append_only /)

  await db.exec('DROP TRIGGER application_events_append_only ON application_events')
  assert.equal(compareSchemas(expected, await describeSchema(db)).unexpected.length, 0)
  assert.equal(compareSchemas(expected, await describeSchema(db)).missing.length, 1)
})

test('the down file returns the schema to exactly 0004 and keeps the users', async () => {
  // Start from exactly 0005: later migrations have their own down files.
  await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await migrate(db, all.filter((m) => m.name <= '0005_applications.sql'))
  const ada = await addUser('ada@example.com')
  await addEvent(await addApplication(ada, await addPosting(ada)), null, 'saved')
  const down = await readFile(new URL('../../migrations/down/0005_applications.down.sql', import.meta.url), 'utf8')

  await db.exec(`BEGIN; ${down} DELETE FROM schema_migrations WHERE name = '0005_applications.sql'; COMMIT;`)

  const upTo0004 = all.filter((m) => m.name <= '0004_demo_users.sql')
  assert.deepEqual(compareSchemas(await expectedSchemaFor(upTo0004), await describeSchema(db)), { missing: [], unexpected: [] })
  assert.equal(await count('users'), 1)
})
