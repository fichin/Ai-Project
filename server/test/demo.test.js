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
  assert.equal((await visitor.request('GET', '/agents')).body.length, 5)
  const dashboard = (await visitor.request('GET', '/dashboard/summary')).body
  assert.equal(dashboard.stats.projects.total, 4)
  assert.ok(dashboard.usage.some((day) => day.count > 0), 'the usage chart is not empty')
  assert.ok(dashboard.recentActivity.length > 0)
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

test('an expired demo account is signed out at once, before any cleanup deletes it', async () => {
  const visitor = await demoVisitor()
  assert.equal((await visitor.request('GET', '/auth/me')).status, 200)

  await app.pool.query(`UPDATE users SET expires_at = now() - interval '1 second' WHERE id = $1`, [visitor.user.id])

  assert.equal((await visitor.request('GET', '/auth/me')).status, 401)
  assert.equal((await visitor.request('GET', '/projects')).status, 401)
})

test('a real account is not a demo account', async () => {
  const user = await app.signedInUser()
  const me = await user.request('GET', '/auth/me')
  assert.equal(me.body.user.isDemo, false)
  assert.equal(me.body.user.expiresAt, null)
})
