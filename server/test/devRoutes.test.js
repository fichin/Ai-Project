import { startTestApp } from './helpers/app.js'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { env } from '../src/config/env.js'
import { createApp } from '../src/app.js'

let app

before(async () => {
  app = await startTestApp()
})
after(() => app.close())

test('outside production, /dev/sentry-test throws and answers a generic 500', async () => {
  const res = await app.client().request('GET', '/dev/sentry-test')
  assert.equal(res.status, 500)
  // The error's own text stays on the server.
  assert.deepEqual(res.body, { error: 'Internal server error' })
})

// The same app, built the way production builds it, on the same database.
async function productionApp() {
  const original = env.nodeEnv
  env.nodeEnv = 'production'
  try {
    const server = createApp().listen(0, '127.0.0.1')
    await once(server, 'listening')
    return server
  } finally {
    env.nodeEnv = original
  }
}

test('in production the dev routes do not exist, signed in or not', async () => {
  const user = await app.signedInUser()
  const server = await productionApp()
  try {
    const base = `http://127.0.0.1:${server.address().port}/api`
    // Anonymous: stopped by requireAuth before any route is even looked up.
    assert.equal((await fetch(`${base}/dev/sentry-test`)).status, 401)
    assert.equal((await fetch(`${base}/dev/outbox`)).status, 401)

    // Signed in: no such route.
    const login = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: user.password }),
    })
    const session = login.headers.getSetCookie()[0].split(';')[0]
    for (const path of ['/dev/sentry-test', '/dev/outbox']) {
      const res = await fetch(`${base}${path}`, { headers: { cookie: session } })
      assert.equal(res.status, 404, path)
    }
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
