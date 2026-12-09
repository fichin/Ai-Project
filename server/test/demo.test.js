// "Try the demo" over real HTTP: each visitor gets their own seeded account.
import { startTestApp } from './helpers/app.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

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

async function demoVisitor() {
  const visitor = app.client()
  const res = await visitor.request('POST', '/demo')
  assert.equal(res.status, 201)
  return Object.assign(visitor, { user: res.body.user })
}

test('POST /demo signs the visitor into a fresh demo account that expires in 24 hours', async () => {
  const before = Date.now()
  const visitor = await demoVisitor()

  const me = await visitor.request('GET', '/auth/me')
  assert.equal(me.status, 200)
  assert.equal(me.body.user.isDemo, true)
  assert.equal(me.body.user.emailVerified, true)
  assert.match(me.body.user.email, /^demo-[0-9a-f]{18}@demo\.invalid$/)
  const expiresIn = new Date(me.body.user.expiresAt).getTime() - before
  assert.ok(Math.abs(expiresIn - 24 * 60 * 60 * 1000) < 60_000, `expires in ${expiresIn} ms`)
})

test('the visitor lands in a workspace that already has data', async () => {
  const visitor = await demoVisitor()

  assert.equal((await visitor.request('GET', '/projects')).body.length, 4)
  assert.equal((await visitor.request('GET', '/helper-runs')).body.runs.length, 3, 'the sample drafts and interview prep')
  const applications = (await visitor.request('GET', '/applications')).body
  assert.equal(applications.length, 8)
  const detail = (await visitor.request('GET', `/applications/${applications[0].id}`)).body
  assert.ok(detail.events.length >= 1, 'each application comes with its history')
  const dashboard = (await visitor.request('GET', '/dashboard/summary')).body
  assert.equal(dashboard.stats.projects.total, 4)
  assert.ok(dashboard.usage.some((day) => day.count > 0), 'the usage chart is not empty')
  assert.ok(dashboard.recentActivity.length > 0)
})

// The sample CV is text only: it works everywhere a CV is used, but there is
// no file behind it and nothing of a demo visitor reaches the storage bucket.
test('the visitor has a text-only sample CV to read, correct and delete', async () => {
  const visitor = await demoVisitor()

  const list = (await visitor.request('GET', '/documents')).body
  assert.equal(list.length, 1)
  assert.equal(list[0].hasFile, false)
  assert.equal(list[0].fileName, null)
  assert.ok(list[0].textLength > 500, 'a believable CV, not a placeholder')

  const sample = (await visitor.request('GET', `/documents/${list[0].id}`)).body
  assert.match(sample.extractedText, /^Sam Rivera\nJunior Frontend Developer/)
  assert.match(sample.extractedText, /React/)

  const corrected = await visitor.request('PATCH', `/documents/${sample.id}`, {
    extractedText: `${sample.extractedText}\nLanguages: English, Spanish`,
  })
  assert.equal(corrected.status, 200)

  const file = await visitor.raw('GET', `/documents/${sample.id}/file`)
  assert.equal(file.status, 404)
  assert.equal((await file.json()).error, 'This CV has no file, only text.')

  assert.equal((await visitor.request('DELETE', `/documents/${sample.id}`)).status, 204)
  assert.deepEqual((await visitor.request('GET', '/documents')).body, [])
})

test("two visitors never see each other's data", async () => {
  const ada = await demoVisitor()
  const bob = await demoVisitor()
  assert.notEqual(ada.user.id, bob.user.id)

  const adaProjects = (await ada.request('GET', '/projects')).body
  const bobProjects = (await bob.request('GET', '/projects')).body
  const adaIds = new Set(adaProjects.map((p) => p.id))
  assert.ok(bobProjects.every((p) => !adaIds.has(p.id)))
  assert.equal((await bob.request('GET', `/projects/${adaProjects[0].id}`)).status, 404)
  const [adaApplication] = (await ada.request('GET', '/applications')).body
  assert.equal((await bob.request('GET', `/applications/${adaApplication.id}`)).status, 404)

  await ada.request('POST', '/projects', { name: 'Only Ada typed this' })
  const bobNames = (await bob.request('GET', '/projects')).body.map((p) => p.name)
  assert.ok(!bobNames.includes('Only Ada typed this'))
})

test('the session cookie lasts as long as the demo account, not the usual 30 days', async () => {
  const res = await fetch(`${app.baseUrl}/demo`, { method: 'POST' })
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('session_token='))
  const maxAge = Number(/Max-Age=(\d+)/.exec(cookie)[1])
  assert.ok(maxAge > 23 * 60 * 60 && maxAge <= 24 * 60 * 60, `Max-Age=${maxAge}`)
})

test('nobody can log in to a demo account with a password', async () => {
  const visitor = await demoVisitor()
  const login = await app.client().request('POST', '/auth/login', { email: visitor.user.email, password: '' })
  assert.equal(login.status, 401)
})

// One read from every router behind requireAuth (see app.js), plus /auth/me.
// The hourly cleanup only deletes expired rows later: until then, the check
// in getSessionUser is all that keeps an expired session out.
async function protectedPaths(visitor) {
  const [application] = (await visitor.request('GET', '/applications')).body
  return [
    '/auth/me',
    '/chat/status',
    '/projects',
    '/applications',
    `/applications/${application.id}/analyses`,
    '/helper-runs',
    '/documents',
    '/conversations',
    '/dashboard/summary',
    '/activity',
    '/notifications',
    '/preferences',
  ]
}

async function assertSignedOutEverywhere(visitor, paths) {
  for (const path of paths) {
    const res = await visitor.request('GET', path)
    assert.equal(res.status, 401, `GET ${path} answered ${res.status}`)
    assert.equal(res.body.error, 'Authentication required.')
  }
  assert.equal((await visitor.request('POST', '/projects', { name: 'After expiry' })).status, 401)
}

test('an expired demo account is signed out everywhere at once, before any cleanup deletes it', async () => {
  const visitor = await demoVisitor()
  const paths = await protectedPaths(visitor)
  for (const path of paths) {
    assert.equal((await visitor.request('GET', path)).status, 200, `GET ${path} before expiry`)
  }

  await app.pool.query(`UPDATE users SET expires_at = now() - interval '1 second' WHERE id = $1`, [visitor.user.id])

  await assertSignedOutEverywhere(visitor, paths)
  // Still in the database: it was refused, not cleaned up.
  const { rows } = await app.pool.query('SELECT 1 FROM users WHERE id = $1', [visitor.user.id])
  assert.equal(rows.length, 1)
})

// The other half of the check: the session's own expiry, while the user is
// still valid. A demo session normally ends with its user; this proves the
// session row is checked on its own too.
test('an expired demo session is refused even while its account is still valid', async () => {
  const visitor = await demoVisitor()
  const paths = await protectedPaths(visitor)

  await app.pool.query(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1`, [
    visitor.user.id,
  ])

  await assertSignedOutEverywhere(visitor, paths)
})

test('a real account is not a demo account', async () => {
  const user = await app.signedInUser()
  const me = await user.request('GET', '/auth/me')
  assert.equal(me.body.user.isDemo, false)
  assert.equal(me.body.user.expiresAt, null)
})

// Demo caps are pinned in helpers/env.js: 4 conversations (2 of them seeded)
// and 3 AI replies a day, against 12 a day for a real account.
const chat = (visitor, message, conversationId) =>
  visitor.request('POST', '/chat', { message, ...(conversationId && { conversationId }) })

test('the seeded conversations count: a demo visitor can start 2 new chats, not more', async () => {
  const visitor = await demoVisitor()
  assert.equal((await chat(visitor, 'first new chat')).status, 200)
  assert.equal((await chat(visitor, 'second new chat')).status, 200)

  const third = await chat(visitor, 'third new chat')
  assert.equal(third.status, 429)
  assert.match(third.body.error, /limit on open conversations/)
  assert.equal((await visitor.request('GET', '/conversations')).body.length, 4)
})

test('POST /conversations applies the same demo cap: 2 new conversations, not more', async () => {
  const visitor = await demoVisitor()
  assert.equal((await visitor.request('POST', '/conversations', {})).status, 201)
  assert.equal((await visitor.request('POST', '/conversations', {})).status, 201)

  const third = await visitor.request('POST', '/conversations', {})
  assert.equal(third.status, 429)
  assert.match(third.body.error, /limit on open conversations/)
  assert.equal((await visitor.request('GET', '/conversations')).body.length, 4)
})

test('a demo visitor reaches the daily AI cap sooner than a real account', async () => {
  const visitor = await demoVisitor()
  const real = await app.signedInUser()

  const first = await chat(visitor, 'reply 1')
  await chat(visitor, 'reply 2', first.body.conversationId)
  await chat(visitor, 'reply 3', first.body.conversationId)
  const fourth = await chat(visitor, 'reply 4', first.body.conversationId)
  assert.equal(fourth.status, 429)
  assert.match(fourth.body.error, /today's demo message limit/)

  // Same number of messages from a real account: still well under its cap.
  const own = await chat(real, 'reply 1')
  for (let i = 2; i <= 4; i += 1) {
    assert.equal((await chat(real, `reply ${i}`, own.body.conversationId)).status, 200)
  }
})
