// Migration 0007: AI fit analyses. Every rule the table enforces is tested
// here against the real migration, so a route or service bug can't get past it.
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

// A user with one application and one text-only CV: what an analysis needs.
async function userWithApplicationAndCv(email) {
  const { id: userId } = await one('INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id', [email, 'Test'])
  const { id: postingId } = await one(
    `INSERT INTO job_postings (user_id, company, title, raw_text) VALUES ($1, 'Acme', 'Frontend Developer', 'React, TypeScript') RETURNING id`,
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

const REPORT = { score: 72, matched: [], missing: [], required_skills: [], reasons: [] }

function addAnalysis({ userId, applicationId, documentId }, fields = {}) {
  const row = {
    user_id: userId,
    application_id: applicationId,
    document_id: documentId,
    status: 'succeeded',
    report: JSON.stringify(REPORT),
    error: null,
    model: 'openai/gpt-oss-120b',
    prompt_version: 'fit-analysis.v1',
    inputs_hash: 'abc123',
    ...fields,
  }
  const columns = Object.keys(row)
  return db.query(
    `INSERT INTO analyses (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
    Object.values(row),
  )
}

async function count(table) {
  return (await one(`SELECT count(*)::int AS n FROM ${table}`)).n
}

test('a succeeded analysis keeps its report; cost defaults to 0, tokens can be unknown', async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  const { rows } = await addAnalysis(ada, { input_tokens: 3200, output_tokens: 900, latency_ms: 4100 })
  assert.deepEqual(rows[0].report, REPORT)
  assert.equal(Number(rows[0].cost_usd), 0)
  assert.ok(rows[0].created_at instanceof Date)

  const unknownTokens = await addAnalysis(ada, { status: 'failed', report: null, error: 'AI is busy, try again in a minute.' })
  assert.equal(unknownTokens.rows[0].input_tokens, null)
})

test('a report only when it succeeded, an error only when it failed', async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  await assert.rejects(addAnalysis(ada, { report: null }), /analyses_report_when_succeeded/)
  // Each bad row breaks exactly one rule, so the error names that rule.
  await assert.rejects(addAnalysis(ada, { status: 'failed', error: 'x' }), /analyses_report_when_succeeded/)
  await assert.rejects(addAnalysis(ada, { error: 'oops' }), /analyses_error_when_failed/)
  await assert.rejects(addAnalysis(ada, { status: 'failed', report: null }), /analyses_error_when_failed/)
})

test('status, tokens, time and cost must make sense', async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  await assert.rejects(addAnalysis(ada, { status: 'pending', report: null }), /analyses_status_check/)
  await assert.rejects(addAnalysis(ada, { input_tokens: -1 }), /analyses_input_tokens_check/)
  await assert.rejects(addAnalysis(ada, { latency_ms: -5 }), /analyses_latency_ms_check/)
  await assert.rejects(addAnalysis(ada, { cost_usd: -0.01 }), /analyses_cost_usd_check/)
})

test("an analysis can't point at another user's application", async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  const bob = await userWithApplicationAndCv('bob@example.com')
  await assert.rejects(addAnalysis({ ...bob, applicationId: ada.applicationId }), /analyses_application_same_user/)
})

// A report quotes the CV: an analysis with someone else's CV would put their
// personal data into this user's report.
test("an analysis can't use another user's CV", async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  const bob = await userWithApplicationAndCv('bob@example.com')
  await assert.rejects(addAnalysis({ ...bob, documentId: ada.documentId }), /analyses_document_same_user/)
  assert.equal(await count('analyses'), 0)
})

test('deleting the application, the CV or the user deletes the analysis', async () => {
  const ada = await userWithApplicationAndCv('ada@example.com')
  await addAnalysis(ada)
  await db.query('DELETE FROM applications WHERE id = $1', [ada.applicationId])
  assert.equal(await count('analyses'), 0)

  const bob = await userWithApplicationAndCv('bob@example.com')
  await addAnalysis(bob)
  await db.query('DELETE FROM documents WHERE id = $1', [bob.documentId])
  assert.equal(await count('analyses'), 0, 'a report quotes the CV, so it goes with it')

  const cy = await userWithApplicationAndCv('cy@example.com')
  await addAnalysis(cy)
  await db.query('DELETE FROM users WHERE id = $1', [cy.userId])
  assert.equal(await count('analyses'), 0)
})

test('the indexes serve "latest report of an application" and the daily cap', async () => {
  const { rows } = await db.query(
    `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'analyses' AND indexname LIKE 'idx_%' ORDER BY indexname`,
  )
  const defs = Object.fromEntries(rows.map((r) => [r.indexname, r.indexdef]))
  assert.match(defs.idx_analyses_application_id_created_at, /\(application_id, created_at DESC\)$/)
  assert.match(defs.idx_analyses_user_id_created_at, /\(user_id, created_at\)$/)
})

test('the down file returns the schema to exactly 0006 and keeps the users', async () => {
  await addAnalysis(await userWithApplicationAndCv('ada@example.com'))
  const down = (name) => readFile(new URL(`../../migrations/down/${name}`, import.meta.url), 'utf8')

  // Newest first: 0008's helper_runs depends on the constraints 0007 added.
  await db.exec(`BEGIN; ${await down('0008_helper_runs.down.sql')} ${await down('0007_analyses.down.sql')}
    DELETE FROM schema_migrations WHERE name IN ('0007_analyses.sql', '0008_helper_runs.sql'); COMMIT;`)

  const upTo0006 = all.filter((m) => m.name <= '0006_documents.sql')
  assert.deepEqual(compareSchemas(await expectedSchemaFor(upTo0006), await describeSchema(db)), { missing: [], unexpected: [] })
  assert.equal(await count('users'), 1)
})
