// The demo seed, on a real migrated database through the real pg driver
// (PGlite locally, Postgres 17 in CI): the batched inserts send arrays as
// parameters, which a mock would never check.
// First import on purpose: it sets process.env before src/config/env.js runs.
import './helpers/env.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDatabase } from './helpers/db.js'
import { daysAgo, setPostgresPoolForTests, withTransaction } from '../src/db/postgresClient.js'
import { countAssistantMessagesByUserSince } from '../src/db/messagesRepository.js'
import { countAiCallsSince } from '../src/db/aiUsageRepository.js'
import { getUsageSeries } from '../src/db/dashboardRepository.js'
import { SAMPLE_HELPER_OUTPUTS, SAMPLE_REPORT, seedDemoUser } from '../src/seed/demoSeed.js'
import { countHelperRunsByUserSince } from '../src/db/helperRunsRepository.js'
import { HELPERS } from '../src/services/helpers/runHelper.js'
import { countAnalysesByUserSince } from '../src/db/analysesRepository.js'
import { validateReport } from '../src/services/analysis/reportSchema.js'
import { findFabricatedEvidence } from '../src/services/analysis/evidence.js'

// Every table the seed writes to, each reachable from the user.
const PER_USER = {
  projects: 'SELECT count(*)::int AS n FROM projects WHERE user_id = $1',
  conversations: 'SELECT count(*)::int AS n FROM conversations WHERE user_id = $1',
  messages: 'SELECT count(*)::int AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.user_id = $1',
  activityEvents: 'SELECT count(*)::int AS n FROM activity_events WHERE user_id = $1',
  notifications: 'SELECT count(*)::int AS n FROM notifications WHERE user_id = $1',
  jobPostings: 'SELECT count(*)::int AS n FROM job_postings WHERE user_id = $1',
  applications: 'SELECT count(*)::int AS n FROM applications WHERE user_id = $1',
  documents: 'SELECT count(*)::int AS n FROM documents WHERE user_id = $1',
  analyses: 'SELECT count(*)::int AS n FROM analyses WHERE user_id = $1',
  helperRuns: 'SELECT count(*)::int AS n FROM helper_runs WHERE user_id = $1',
  applicationEvents:
    'SELECT count(*)::int AS n FROM application_events e JOIN applications a ON a.id = e.application_id WHERE a.user_id = $1',
}

let database

before(async () => {
  database = await createTestDatabase()
  setPostgresPoolForTests(database.pool)
})

after(async () => {
  setPostgresPoolForTests(null)
  await database.close()
})

beforeEach(async () => {
  await database.truncate()
})

let counter = 0
async function demoUser(client = database.pool) {
  counter += 1
  const { rows } = await client.query(
    `INSERT INTO users (email, name, is_demo, expires_at) VALUES ($1, 'Demo visitor', true, now() + interval '24 hours') RETURNING id`,
    [`demo-${counter}@demo.invalid`],
  )
  return rows[0].id
}

function seed(userId, now) {
  return withTransaction((client) => seedDemoUser(client, userId, now), database.pool)
}

async function countsFor(userId) {
  const counts = {}
  for (const [name, sql] of Object.entries(PER_USER)) {
    counts[name] = (await database.pool.query(sql, [userId])).rows[0].n
  }
  return counts
}

test('seeds every table for that user, and reports what it seeded', async () => {
  const userId = await demoUser()
  const summary = await seed(userId)

  assert.deepEqual(summary, {
    projects: 4,
    conversations: 2,
    messages: 12,
    activityEvents: 4,
    notifications: 3,
    jobPostings: 8,
    applications: 8,
    applicationEvents: 19,
    documents: 1,
    analyses: 1,
    helperRuns: 3,
  })
  assert.deepEqual(await countsFor(userId), summary)
})

// Agents are retired (PR 13b): the table stays until a later migration drops
// it, but a new demo has none. The AI helpers took their place.
test('the demo seeds no agents', async () => {
  const userId = await demoUser()
  await seed(userId)
  const { rows } = await database.pool.query('SELECT count(*)::int AS n FROM agents WHERE user_id = $1', [userId])
  assert.equal(rows[0].n, 0)
})

test('every status has an example, and two notifications are unread', async () => {
  const userId = await demoUser()
  await seed(userId)
  const { pool } = database

  const projects = await pool.query('SELECT status FROM projects WHERE user_id = $1 ORDER BY status', [userId])
  assert.deepEqual(projects.rows.map((r) => r.status), ['active', 'archived', 'completed', 'planning'])
  const applications = await pool.query('SELECT DISTINCT status FROM applications WHERE user_id = $1 ORDER BY status', [userId])
  assert.deepEqual(applications.rows.map((r) => r.status), ['applied', 'interviewing', 'offer', 'rejected', 'saved', 'withdrawn'])
  const unread = await pool.query('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [userId])
  assert.equal(unread.rows[0].n, 2)
})

test('two demo users get separate data, and events only point at their own projects', async () => {
  const ada = await demoUser()
  const bob = await demoUser()
  await seed(ada)
  await seed(bob)

  assert.deepEqual(await countsFor(ada), await countsFor(bob))
  const crossedEvents = await database.pool.query(
    `SELECT count(*)::int AS n FROM activity_events e JOIN projects p ON e.entity_type = 'project' AND p.id = e.entity_id
     WHERE e.user_id <> p.user_id`,
  )
  assert.equal(crossedEvents.rows[0].n, 0)
})

// The seed maps ids back by name (RETURNING order isn't guaranteed). A
// duplicate name would quietly send rows to the wrong parent.
test('seeded names are unique, so ids can be matched back by name', async () => {
  const userId = await demoUser()
  await seed(userId)

  for (const [table, column] of [['projects', 'name'], ['conversations', 'title'], ['job_postings', 'company']]) {
    const { rows } = await database.pool.query(
      `SELECT count(*)::int AS total, count(DISTINCT ${column})::int AS distinct FROM ${table} WHERE user_id = $1`,
      [userId],
    )
    assert.equal(rows[0].distinct, rows[0].total, `duplicate ${column} in seeded ${table}`)
  }
})

// Instead of timing the seed (a busy CI runner is slow, see the pool.end()
// fix): count its queries. One per table, however much data there is; a
// loop with one INSERT per row would show up here as about 70.
test('the seed sends a small, fixed number of queries: one per table', async () => {
  const userId = await demoUser()
  let queries = 0
  await withTransaction(async (client) => {
    const counting = { query: (...args) => ((queries += 1), client.query(...args)) }
    await seedDemoUser(counting, userId)
  }, database.pool)

  assert.equal(queries, Object.keys(PER_USER).length)
})

test('a failure halfway leaves nothing behind: the user and the seed share one transaction', async () => {
  let queries = 0
  await assert.rejects(
    withTransaction(async (client) => {
      const userId = await demoUser(client)
      const failsOnFourth = {
        query: (...args) => {
          queries += 1
          if (queries === 4) throw new Error('the database went away')
          return client.query(...args)
        },
      }
      await seedDemoUser(failsOnFourth, userId)
    }, database.pool),
    /went away/,
  )

  const { rows } = await database.pool.query(
    `SELECT (SELECT count(*) FROM users)::int AS users, (SELECT count(*) FROM projects)::int AS projects,
            (SELECT count(*) FROM conversations)::int AS conversations`,
  )
  assert.deepEqual(rows[0], { users: 0, projects: 0, conversations: 0 })
})

test('no seeded reply counts against the AI caps, for the user or the whole site', async () => {
  const userId = await demoUser()
  await seed(userId)

  assert.equal(await countAssistantMessagesByUserSince(userId, daysAgo(1)), 0)
  assert.equal(await countAiCallsSince(daysAgo(1)), 0)
  assert.equal(await countAnalysesByUserSince(userId, daysAgo(1)), 0, 'the sample report leaves both live checks')
  assert.equal(await countHelperRunsByUserSince(userId, daysAgo(1)), 0, 'the sample drafts leave both live helper runs')
})

// The sample report must pass the same checks as a real AI answer: a quote
// that isn't in the sample CV would show the demo inventing evidence.
test('the sample fit report passes the real checks against the seeded CV and job ad', async () => {
  const userId = await demoUser()
  await seed(userId)
  const { rows } = await database.pool.query(
    `SELECT a.report, d.extracted_text AS cv, p.raw_text AS ad, p.company
     FROM analyses a
     JOIN documents d ON d.id = a.document_id
     JOIN applications ap ON ap.id = a.application_id
     JOIN job_postings p ON p.id = ap.job_posting_id
     WHERE a.user_id = $1`,
    [userId],
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].company, 'Northwind Labs')
  assert.deepEqual(rows[0].report, SAMPLE_REPORT)
  assert.deepEqual(validateReport(rows[0].report), [])
  assert.deepEqual(findFabricatedEvidence(rows[0].cv, rows[0].report), [])
  assert.ok(rows[0].ad.includes('TanStack Query'))
})

// The sample drafts must pass the same checks as a real AI answer: a quote
// that isn't in the sample CV would show the demo inventing experience.
test('the sample CV bullets, cover letter and interview prep pass the real checks against the seeded CV and job ad', async () => {
  const userId = await demoUser()
  await seed(userId)
  const { rows } = await database.pool.query(
    `SELECT r.helper, r.output, r.model, r.input_tokens, r.prompt_version, r.inputs_hash, d.extracted_text AS cv, p.raw_text AS ad, p.company
     FROM helper_runs r
     JOIN documents d ON d.id = r.document_id
     JOIN applications ap ON ap.id = r.application_id
     JOIN job_postings p ON p.id = ap.job_posting_id
     WHERE r.user_id = $1
     ORDER BY r.helper`,
    [userId],
  )
  assert.deepEqual(rows.map((r) => r.helper), ['cover_letter', 'cv_tailor', 'interview_coach'])
  for (const row of rows) {
    const helper = HELPERS[row.helper]
    assert.equal(row.company, 'Northwind Labs')
    assert.equal(row.model, 'sample')
    assert.equal(row.input_tokens, null)
    assert.equal(row.prompt_version, helper.promptVersion)
    assert.deepEqual(row.output, SAMPLE_HELPER_OUTPUTS[row.helper])
    assert.deepEqual(helper.validate(row.output, { cvText: row.cv, jobAdText: row.ad }), [], row.helper)
  }
  // The prep shows every case: a full answer, a partial one (points and a
  // gap), and a question the CV can't answer (only a gap).
  const { questions } = SAMPLE_HELPER_OUTPUTS.interview_coach
  assert.ok(questions.some((q) => q.answerPoints.length > 0 && q.gap === ''))
  assert.ok(questions.some((q) => q.answerPoints.length > 0 && q.gap !== ''))
  assert.ok(questions.some((q) => q.answerPoints.length === 0 && q.gap !== ''))
})

// The application page shows each history in id order: the seed must write
// every step after the one before it.
test('each seeded history, in id order, is one unbroken chain', async () => {
  const userId = await demoUser()
  await seed(userId)
  const { rows } = await database.pool.query(
    `SELECT e.application_id, e.from_status, e.to_status
     FROM application_events e JOIN applications a ON a.id = e.application_id
     WHERE a.user_id = $1 ORDER BY e.application_id, e.id`,
    [userId],
  )
  for (let i = 0; i < rows.length; i += 1) {
    const before = rows[i - 1]?.application_id === rows[i].application_id ? rows[i - 1].to_status : null
    assert.equal(rows[i].from_status, before, `application ${rows[i].application_id}, event ${i}`)
  }
})

test('every seeded time is in the past, relative to when the seed ran', async () => {
  const now = new Date()
  const userId = await demoUser()
  await seed(userId, now)

  const { rows } = await database.pool.query(
    `SELECT max(t) AS newest FROM (
       SELECT created_at AS t FROM projects WHERE user_id = $1
       UNION ALL SELECT updated_at FROM conversations WHERE user_id = $1
       UNION ALL SELECT read_at FROM notifications WHERE user_id = $1
       UNION ALL SELECT created_at FROM activity_events WHERE user_id = $1
       UNION ALL SELECT updated_at FROM job_postings WHERE user_id = $1
       UNION ALL SELECT updated_at FROM applications WHERE user_id = $1
       UNION ALL SELECT applied_at FROM applications WHERE user_id = $1
       UNION ALL SELECT e.created_at FROM application_events e JOIN applications a ON a.id = e.application_id WHERE a.user_id = $1
       UNION ALL SELECT updated_at FROM documents WHERE user_id = $1
       UNION ALL SELECT created_at FROM analyses WHERE user_id = $1
       UNION ALL SELECT created_at FROM helper_runs WHERE user_id = $1
     ) times`,
    [userId],
  )
  assert.ok(rows[0].newest < now, `newest seeded time ${rows[0].newest.toISOString()} is not in the past`)
})

test('leaves room to try the chat: at most 2 of the default 5 conversations are used', async () => {
  const userId = await demoUser()
  const { conversations } = await seed(userId)
  assert.ok(conversations <= 2)
})

test("the dashboard's 14-day chart has messages on several days, not one spike", async () => {
  const userId = await demoUser()
  await seed(userId)

  const daysWithMessages = (await getUsageSeries(userId)).filter((day) => day.count > 0)
  assert.ok(daysWithMessages.length >= 5, `only ${daysWithMessages.length} days have messages`)
})

// next_action_at is left out of the test above on purpose: it is a plan.
test('next actions are upcoming, so the board has something to do next', async () => {
  const now = new Date()
  const userId = await demoUser()
  await seed(userId, now)

  const { rows } = await database.pool.query(
    'SELECT next_action_at FROM applications WHERE user_id = $1 AND next_action_at IS NOT NULL',
    [userId],
  )
  assert.ok(rows.length >= 3, `only ${rows.length} applications have a next action`)
  for (const { next_action_at: at } of rows) assert.ok(at > now, `${at.toISOString()} is not in the future`)
})

// What the API would have written: an unbroken chain from "saved" that ends at
// the current status, as if the visitor had moved each card themselves.
test('every seeded history is an unbroken chain that ends at the current status', async () => {
  const userId = await demoUser()
  await seed(userId)

  const { rows: applications } = await database.pool.query(
    'SELECT id, status, updated_at FROM applications WHERE user_id = $1',
    [userId],
  )
  for (const application of applications) {
    const { rows: events } = await database.pool.query(
      'SELECT from_status, to_status, created_at FROM application_events WHERE application_id = $1 ORDER BY created_at, id',
      [application.id],
    )
    const chain = JSON.stringify(events.map((e) => [e.from_status, e.to_status]))
    assert.deepEqual([events[0].from_status, events[0].to_status], [null, 'saved'], chain)
    for (let i = 1; i < events.length; i += 1) assert.equal(events[i].from_status, events[i - 1].to_status, chain)
    assert.equal(events.at(-1).to_status, application.status, chain)
    assert.equal(application.updated_at.getTime(), events.at(-1).created_at.getTime(), 'last changed when the last step happened')
  }
})

// The board shows "applied N days ago" from applied_at and the history from
// the events: they must tell the same story.
test('applied_at is exactly when the history says it moved to "applied", and only then', async () => {
  const userId = await demoUser()
  await seed(userId)

  const { rows } = await database.pool.query(
    `SELECT p.company, a.applied_at,
            (SELECT e.created_at FROM application_events e
             WHERE e.application_id = a.id AND e.to_status = 'applied') AS applied_event_at
     FROM applications a JOIN job_postings p ON p.id = a.job_posting_id
     WHERE a.user_id = $1`,
    [userId],
  )
  for (const row of rows) {
    assert.equal(row.applied_at?.toISOString() ?? null, row.applied_event_at?.toISOString() ?? null, row.company)
  }
})
