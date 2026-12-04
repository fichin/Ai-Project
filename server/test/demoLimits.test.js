// The cap on live demo accounts. Its own file, because node --test runs each
// file in its own process: the small cap set here can't reach other tests.
import './helpers/env.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

process.env.MAX_LIVE_DEMO_USERS = '3'
// Imported only now, so src/config/env.js reads the cap set above.
const { startTestApp } = await import('./helpers/app.js')

let app

before(async () => {
  app = await startTestApp()
})

after(async () => {
  await app.close()
})

beforeEach(async () => {
  await app.reset()
})

const tryDemo = () => app.client().request('POST', '/demo')

async function fetchDemo() {
  return fetch(`${app.baseUrl}/demo`, { method: 'POST' })
}

async function demoUserCount() {
  const { rows } = await app.pool.query('SELECT count(*)::int AS n FROM users WHERE is_demo')
  return rows[0].n
}

test('when the demo is full, the next visitor gets 503 with Retry-After and no account', async () => {
  for (let i = 0; i < 3; i += 1) assert.equal((await tryDemo()).status, 201)

  const res = await fetchDemo()
  assert.equal(res.status, 503)
  assert.equal((await res.json()).error, 'The demo is full right now. Please try again later.')
  assert.equal(res.headers.getSetCookie().length, 0)
  // The oldest account was created seconds ago, so its slot frees up in about 24 hours.
  const retryAfter = Number(res.headers.get('retry-after'))
  assert.ok(retryAfter > 23 * 60 * 60 && retryAfter <= 24 * 60 * 60, `Retry-After: ${retryAfter}`)
  assert.equal(await demoUserCount(), 3)
})

test('an expired demo account the cleanup has not deleted yet does not hold a slot', async () => {
  const first = await tryDemo()
  await tryDemo()
  await tryDemo()
  await app.pool.query(`UPDATE users SET expires_at = now() - interval '1 second' WHERE id = $1`, [first.body.user.id])

  assert.equal((await tryDemo()).status, 201)
})

test('real accounts do not count toward the demo cap', async () => {
  await app.signedInUser()
  await app.signedInUser()
  for (let i = 0; i < 3; i += 1) assert.equal((await tryDemo()).status, 201)
})

// Only a real test of the lock on Postgres (CI): the PGlite pool has a single
// connection, so there requests already take turns.
test('visitors arriving at the same moment never push it past the cap', async () => {
  const results = await Promise.all(Array.from({ length: 8 }, () => tryDemo()))
  const statuses = results.map((r) => r.status).sort()

  assert.deepEqual(statuses, [201, 201, 201, 503, 503, 503, 503, 503])
  assert.equal(await demoUserCount(), 3)
})
