// The demo seed, on a real migrated database through the real pg driver
// (PGlite locally, Postgres 17 in CI): the batched inserts send arrays as
// parameters, which a mock would never check.
// First import on purpose: it sets process.env before src/config/env.js runs.
import './helpers/env.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDatabase } from './helpers/db.js'
import { daysAgo, setPostgresPoolForTests, withTransaction } from '../src/db/postgresClient.js'
import { countAssistantMessagesByUserSince, countAssistantMessagesSince } from '../src/db/messagesRepository.js'
import { getUsageSeries } from '../src/db/dashboardRepository.js'
import { seedDemoUser } from '../src/seed/demoSeed.js'

// Every table the seed writes to, each reachable from the user.
const PER_USER = {
  projects: 'SELECT count(*)::int AS n FROM projects WHERE user_id = $1',
  agents: 'SELECT count(*)::int AS n FROM agents WHERE user_id = $1',
  conversations: 'SELECT count(*)::int AS n FROM conversations WHERE user_id = $1',
  messages: 'SELECT count(*)::int AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.user_id = $1',
  activityEvents: 'SELECT count(*)::int AS n FROM activity_events WHERE user_id = $1',
  notifications: 'SELECT count(*)::int AS n FROM notifications WHERE user_id = $1',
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

  assert.deepEqual(summary, { projects: 4, agents: 5, conversations: 2, messages: 12, activityEvents: 10, notifications: 3 })
  assert.deepEqual(await countsFor(userId), summary)
})

test('every status has an example, and two notifications are unread', async () => {
  const userId = await demoUser()
  await seed(userId)
  const { pool } = database

  const projects = await pool.query('SELECT status FROM projects WHERE user_id = $1 ORDER BY status', [userId])
  assert.deepEqual(projects.rows.map((r) => r.status), ['active', 'archived', 'completed', 'planning'])
  const agents = await pool.query('SELECT DISTINCT status FROM agents WHERE user_id = $1 ORDER BY status', [userId])
  assert.deepEqual(agents.rows.map((r) => r.status), ['active', 'draft', 'paused'])
  const unread = await pool.query('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [userId])
  assert.equal(unread.rows[0].n, 2)
})

test('two demo users get separate data, and agents only point at their own projects', async () => {
  const ada = await demoUser()
  const bob = await demoUser()
  await seed(ada)
  await seed(bob)

  assert.deepEqual(await countsFor(ada), await countsFor(bob))
  const crossed = await database.pool.query(
    `SELECT count(*)::int AS n FROM agents a JOIN projects p ON p.id = a.project_id WHERE a.user_id <> p.user_id`,
  )
  assert.equal(crossed.rows[0].n, 0)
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

  for (const [table, column] of [['projects', 'name'], ['agents', 'name'], ['conversations', 'title']]) {
    const { rows } = await database.pool.query(
      `SELECT count(*)::int AS total, count(DISTINCT ${column})::int AS distinct FROM ${table} WHERE user_id = $1`,
      [userId],
    )
    assert.equal(rows[0].distinct, rows[0].total, `duplicate ${column} in seeded ${table}`)
  }
})

// Instead of timing the seed (a busy CI runner is slow, see the pool.end()
// fix): count its queries. One per table, however much data there is; a
// loop with one INSERT per row would show up here as about 40.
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
  assert.equal(await countAssistantMessagesSince(daysAgo(1)), 0)
})

test('every seeded time is in the past, relative to when the seed ran', async () => {
  const now = new Date()
  const userId = await demoUser()
  await seed(userId, now)

  const { rows } = await database.pool.query(
    `SELECT max(t) AS newest FROM (
       SELECT created_at AS t FROM projects WHERE user_id = $1
       UNION ALL SELECT updated_at FROM agents WHERE user_id = $1
       UNION ALL SELECT updated_at FROM conversations WHERE user_id = $1
       UNION ALL SELECT read_at FROM notifications WHERE user_id = $1
       UNION ALL SELECT created_at FROM activity_events WHERE user_id = $1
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
