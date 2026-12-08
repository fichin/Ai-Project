// Migration 0008: AI helper runs (CV tailor, cover letter, interview coach).
// Every rule the table enforces is tested here against the real migration.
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
  return (await db.query(sql, params)).rows[0]
}

async function userWithApplicationAndCv(email) {
  const { id: userId } = await one('INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id', [email, 'Test'])
  const { id: postingId } = await one(
    `INSERT INTO job_postings (user_id, company, title, raw_text) VALUES ($1, 'Acme', 'Frontend Developer', 'React') RETURNING id`,
    [userId],
  )
  const { id: applicationId } = await one('INSERT INTO applications (user_id, job_posting_id) VALUES ($1, $2) RETURNING id', [
    userId,
    postingId,
  ])
  const { id: documentId } = await one(`INSERT INTO documents (user_id, extracted_text) VALUES ($1, 'React developer') RETURNING id`, [
    userId,
  ])
  return { userId, applicationId, documentId }
}

function addRun({ userId, applicationId, documentId }, fields = {}) {
  const row = {
    user_id: userId,
    application_id: applicationId,
    document_id: documentId,
    helper: 'cv_tailor',
    status: 'succeeded',
    output: JSON.stringify({ bullets: [] }),
    error: null,
    model: 'openai/gpt-oss-120b',
    prompt_version: 'cv-tailor.v1',
    inputs_hash: 'abc123',
    ...fields,
  }
  const columns = Object.keys(row)
  return db.query(
    `INSERT INTO helper_runs (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
    Object.values(row),
  )
}

async function count(table) {
  return (await one(`SELECT count(*)::int AS n FROM ${table}`)).n
}

test('each of the three helpers can save a run; cost defaults to 0, tokens can be unknown', async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  for (const helper of ['cv_tailor', 'cover_letter', 'interview_coach']) {
    const { rows } = await addRun(ada, { helper, input_tokens: 3000, output_tokens: 800, latency_ms: 3900 })
    assert.equal(rows[0].helper, helper)
    assert.equal(Number(rows[0].cost_usd), 0)
    assert.ok(rows[0].created_at instanceof Date)
  }
  const busy = await addRun(ada, { status: 'failed', output: null, error: 'AI is busy, try again in a minute.' })
  assert.equal(busy.rows[0].input_tokens, null)
})

test('only the three known helpers', async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  await assert.rejects(addRun(ada, { helper: 'job_scout' }), /helper_runs_helper_check/)
})

test('an output only when it succeeded, an error only when it failed', async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  await assert.rejects(addRun(ada, { output: null }), /helper_runs_output_when_succeeded/)
  await assert.rejects(addRun(ada, { status: 'failed', error: 'x' }), /helper_runs_output_when_succeeded/)
  await assert.rejects(addRun(ada, { error: 'oops' }), /helper_runs_error_when_failed/)
  await assert.rejects(addRun(ada, { status: 'failed', output: null }), /helper_runs_error_when_failed/)
})

test('status, tokens, time and cost must make sense', async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  await assert.rejects(addRun(ada, { status: 'running', output: null }), /helper_runs_status_check/)
  await assert.rejects(addRun(ada, { output_tokens: -1 }), /helper_runs_output_tokens_check/)
  await assert.rejects(addRun(ada, { latency_ms: -5 }), /helper_runs_latency_ms_check/)
  await assert.rejects(addRun(ada, { cost_usd: -0.01 }), /helper_runs_cost_usd_check/)
})

// A helper's output quotes the CV: someone else's application or CV would put
// their data into this user's run.
test("a run can't point at another user's application or CV", async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  const bob = await userWithApplicationAndCv('bob@example.com')
  await assert.rejects(addRun({ ...bob, applicationId: ada.applicationId }), /helper_runs_application_same_user/)
  await assert.rejects(addRun({ ...bob, documentId: ada.documentId }), /helper_runs_document_same_user/)
  assert.equal(await count('helper_runs'), 0)
})

test('deleting the application, the CV or the user deletes the run', async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  await addRun(ada)
  await db.query('DELETE FROM applications WHERE id = $1', [ada.applicationId])
  assert.equal(await count('helper_runs'), 0)

  const bob = await userWithApplicationAndCv('bob@example.com')
  await addRun(bob)
  await db.query('DELETE FROM documents WHERE id = $1', [bob.documentId])
  assert.equal(await count('helper_runs'), 0, 'the output quotes the CV, so it goes with it')

  const cy = await userWithApplicationAndCv('cy@example.com')
  await addRun(cy)
  await db.query('DELETE FROM users WHERE id = $1', [cy.userId])
  assert.equal(await count('helper_runs'), 0)
})

test('the indexes serve "latest runs of an application" and the daily cap', async () => {
  const { rows } = await db.query(
    `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'helper_runs' AND indexname LIKE 'idx_%' ORDER BY indexname`,
  )
  const defs = Object.fromEntries(rows.map((r) => [r.indexname, r.indexdef]))
  assert.match(defs.idx_helper_runs_application_id_created_at, /\(application_id, created_at DESC\)$/)
  assert.match(defs.idx_helper_runs_user_id_created_at, /\(user_id, created_at\)$/)
})

test('the down file returns the schema to exactly 0007 and keeps the analyses', async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  await addRun(ada)
  await db.query(
    `INSERT INTO analyses (user_id, application_id, document_id, status, report, model, prompt_version, inputs_hash)
     VALUES ($1, $2, $3, 'succeeded', '{}', 'm', 'fit-analysis.v1', 'h')`,
    [ada.userId, ada.applicationId, ada.documentId],
  )
  const down = await readFile(new URL('../../migrations/down/0008_helper_runs.down.sql', import.meta.url), 'utf8')

  await db.exec(`BEGIN; ${down} DELETE FROM schema_migrations WHERE name = '0008_helper_runs.sql'; COMMIT;`)

  const upTo0007 = all.filter((m) => m.name <= '0007_analyses.sql')
  assert.deepEqual(compareSchemas(await expectedSchemaFor(upTo0007), await describeSchema(db)), { missing: [], unexpected: [] })
  assert.equal(await count('analyses'), 1)
})
