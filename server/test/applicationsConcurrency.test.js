// Two status changes to the same application at the same moment (a double
// click, two tabs). Needs a real Postgres server: the local PGlite setup runs
// one connection at a time, so it can't race. Runs in CI on Postgres 17.
// First import on purpose: it sets process.env before src/config/env.js runs.
import './helpers/env.js'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDatabase } from './helpers/db.js'
import { setPostgresPoolForTests } from '../src/db/postgresClient.js'
import { createApplication, getApplicationByIdForUser, updateApplication } from '../src/db/applicationsRepository.js'

const skip = process.env.TEST_DATABASE_URL ? false : 'needs a real Postgres server (set TEST_DATABASE_URL; CI does)'

let database

before(async () => {
  if (skip) return
  database = await createTestDatabase()
  setPostgresPoolForTests(database.pool)
})

after(async () => {
  if (skip) return
  setPostgresPoolForTests(null)
  await database.close()
})

async function waitForLockWaiters(n) {
  for (let i = 0; i < 200; i += 1) {
    const { rows } = await database.pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    )
    if (rows[0].n >= n) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error(`never saw ${n} sessions waiting on a lock`)
}

test('two status changes at once: the history stays one unbroken chain', { skip }, async () => {
  const { rows } = await database.pool.query(`INSERT INTO users (email, name) VALUES ('ada@example.com', 'Ada') RETURNING id`)
  const ada = rows[0].id
  const { id } = await createApplication(ada, { posting: { company: 'Acme', title: 'Junior Frontend Developer' } })

  // Hold the row so both updates have to queue behind it, then let them go together.
  const holder = await database.pool.connect()
  let a
  let b
  try {
    await holder.query('BEGIN')
    await holder.query('SELECT id FROM applications WHERE id = $1 FOR UPDATE', [id])

    a = updateApplication(id, ada, { status: 'applied' })
    b = updateApplication(id, ada, { status: 'interviewing' })
    await waitForLockWaiters(2)
  } finally {
    await holder.query('COMMIT')
    holder.release()
  }
  await Promise.all([a, b])

  const { status, events } = await getApplicationByIdForUser(id, ada)
  const chain = events.map((e) => [e.from_status, e.to_status])
  assert.equal(events.length, 3, JSON.stringify(chain))
  for (let i = 1; i < events.length; i += 1) {
    assert.equal(events[i].from_status, events[i - 1].to_status, `the history must not skip a step: ${JSON.stringify(chain)}`)
  }
  assert.equal(events.at(-1).to_status, status, 'the history ends at the current status')
})
