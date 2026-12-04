// The per-IP limit on POST /demo. Its own file, because node --test runs each
// file in its own process: the small limit set here can't reach other tests,
// and no earlier test has used up this process's in-memory counts.
import './helpers/env.js'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'

process.env.DEMO_RATE_LIMIT_MAX = '2'
// Imported only now, so src/config/env.js reads the limit set above.
const { startTestApp } = await import('./helpers/app.js')

let app

before(async () => {
  app = await startTestApp()
})

after(async () => {
  await app.close()
})

test('one network gets 2 demo accounts, then a clear 429 that creates nothing', async () => {
  assert.equal((await app.client().request('POST', '/demo')).status, 201)
  assert.equal((await app.client().request('POST', '/demo')).status, 201)

  const third = await app.client().request('POST', '/demo')
  assert.equal(third.status, 429)
  assert.equal(third.body.error, 'Too many demo accounts from this network. Please try again in an hour.')

  const { rows } = await app.pool.query('SELECT count(*)::int AS n FROM users WHERE is_demo')
  assert.equal(rows[0].n, 2)
})

test('the demo limit has its own counts: login from the same network still works', async () => {
  const user = await app.signedInUser()
  assert.equal((await user.request('GET', '/auth/me')).status, 200)
})
