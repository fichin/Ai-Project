// Everything else a user does, plus the plumbing: health, errors, and the
// migrated schema on whatever Postgres this runs on (17 in CI).
import { startTestApp } from './helpers/app.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { compareSchemas, describeSchema, expectedSchemaFor, loadMigrations, migrate, pgClientAdapter } from '../src/db/migrator.js'

let app
let user

before(async () => {
  app = await startTestApp()
})
after(() => app.close())
beforeEach(async () => {
  await app.reset()
  user = await app.signedInUser()
})

test('projects: create, read, update, delete', async () => {
  const created = await user.request('POST', '/projects', { name: '  Job hunt  ', description: 'Q1', status: 'active' })
  assert.equal(created.status, 201)
  assert.equal(created.body.name, 'Job hunt')

  const updated = await user.request('PATCH', `/projects/${created.body.id}`, { status: 'completed' })
  assert.equal(updated.body.status, 'completed')
  assert.equal((await user.request('PATCH', `/projects/${created.body.id}`, {})).status, 400)
  assert.equal((await user.request('POST', '/projects', { name: 'x', status: 'nonsense' })).status, 400)

  assert.equal((await user.request('DELETE', `/projects/${created.body.id}`)).status, 204)
  assert.equal((await user.request('GET', `/projects/${created.body.id}`)).status, 404)
  assert.equal((await user.request('GET', '/projects/abc')).status, 400)
})

test('changes show up in activity and notifications, and can be marked read', async () => {
  const { body: project } = await user.request('POST', '/projects', { name: 'Tracked' })
  await user.request('PATCH', `/projects/${project.id}`, { name: 'Tracked 2' })

  const activity = (await user.request('GET', '/activity')).body
  assert.deepEqual(activity.map((a) => a.type).slice(0, 2), ['project_updated', 'project_created'])

  assert.equal((await user.request('GET', '/notifications/unread-count')).body.count, 2)
  const [latest] = (await user.request('GET', '/notifications')).body
  assert.equal((await user.request('PATCH', `/notifications/${latest.id}/read`)).status, 200)
  assert.equal((await user.request('GET', '/notifications/unread-count')).body.count, 1)
  assert.equal((await user.request('PATCH', '/notifications/read-all')).status, 204)
  assert.equal((await user.request('GET', '/notifications/unread-count')).body.count, 0)
})

test('preferences: defaults, a valid update, and an invalid one', async () => {
  const defaults = (await user.request('GET', '/preferences')).body
  const res = await user.request('PATCH', '/preferences', { sidebarCollapsed: !defaults.sidebarCollapsed })
  assert.equal(res.status, 200)
  assert.equal((await user.request('GET', '/preferences')).body.sidebarCollapsed, !defaults.sidebarCollapsed)
  assert.equal((await user.request('PATCH', '/preferences', { theme: 'neon' })).status, 400)
})

test('theme: a new account starts dark, and a user who picks light keeps light', async () => {
  assert.equal((await user.request('GET', '/preferences')).body.theme, 'dark')

  assert.equal((await user.request('PATCH', '/preferences', { theme: 'light' })).status, 200)
  assert.equal((await user.request('GET', '/preferences')).body.theme, 'light')

  // Saving another field later must not reset the chosen theme.
  await user.request('PATCH', '/preferences', { accent: 'cyan' })
  assert.equal((await user.request('GET', '/preferences')).body.theme, 'light')
})

test('preferences: every landing page in the sidebar can be saved, including the pipeline', async () => {
  for (const page of ['/dashboard', '/pipeline', '/assistant', '/agents', '/projects', '/settings']) {
    const res = await user.request('PATCH', '/preferences', { defaultLandingPage: page })
    assert.equal(res.status, 200, page)
    assert.equal(res.body.defaultLandingPage, page)
  }
  assert.equal((await user.request('PATCH', '/preferences', { defaultLandingPage: '/admin' })).status, 400)
})

test('theme: a demo visitor starts dark', async () => {
  const visitor = app.client()
  assert.equal((await visitor.request('POST', '/demo')).status, 201)
  assert.equal((await visitor.request('GET', '/preferences')).body.theme, 'dark')
})

test('the dashboard counts what the user has', async () => {
  await user.request('POST', '/projects', { name: 'One' })
  const { status, body } = await user.request('GET', '/dashboard/summary')
  assert.equal(status, 200)
  assert.equal(body.recentProjects.length, 1)
  assert.ok(Array.isArray(body.usage))
})

// Agents were retired (PR 13b): no API reads or writes them. The table and
// its rows stay until a later migration drops them (expand now, drop later).
test('the agent API is gone, while the agents table and its rows stay', async () => {
  const me = (await user.request('GET', '/auth/me')).body.user
  await app.pool.query(`INSERT INTO agents (user_id, name) VALUES ($1, 'Made before PR 13b')`, [me.id])

  for (const [method, path] of [['GET', '/agents'], ['POST', '/agents'], ['GET', '/agents/1'], ['PATCH', '/agents/1'], ['DELETE', '/agents/1']]) {
    assert.equal((await user.request(method, path, method === 'GET' || method === 'DELETE' ? undefined : { name: 'x' })).status, 404, `${method} ${path}`)
  }
  const { rows } = await app.pool.query('SELECT count(*)::int AS n FROM agents WHERE user_id = $1', [me.id])
  assert.equal(rows[0].n, 1)
  await user.request('POST', '/projects', { name: 'No counts' })
  const [project] = (await user.request('GET', '/projects')).body
  assert.equal('agentCount' in project, false)
})

test('health endpoints answer, including the real database round trip', async () => {
  assert.equal((await app.client().request('GET', '/health')).body.status, 'ok')
  assert.deepEqual((await app.client().request('GET', '/health/db')).body, { status: 'ok' })
})

test('errors are JSON: unknown route, broken JSON body, oversized body', async () => {
  assert.equal((await user.request('GET', '/nope')).status, 404)

  const post = (body) =>
    fetch(`${app.baseUrl}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
  const broken = await post('{"email":')
  assert.equal(broken.status, 400)
  assert.match((await broken.json()).error, /valid JSON/)
  assert.equal((await post(JSON.stringify({ email: 'x'.repeat(30_000) }))).status, 413)
})

test('every response carries an X-Request-Id, errors included', async () => {
  for (const path of ['/health', '/projects', '/nope']) {
    const res = await fetch(`${app.baseUrl}${path}`)
    assert.match(res.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/, path)
  }
  const echoed = await fetch(`${app.baseUrl}/health`, { headers: { 'X-Request-Id': 'trace-42' } })
  assert.equal(echoed.headers.get('x-request-id'), 'trace-42')
})

test('the migrated schema matches the migrations exactly on this Postgres', async () => {
  // In CI this is Postgres 17, the version Supabase runs, where PGlite is 19.
  // A difference between engines (like PG18's NOT NULL rows) shows up here.
  const migrations = await loadMigrations()
  const diff = compareSchemas(await expectedSchemaFor(migrations), await describeSchema(app.pool))
  assert.deepEqual(diff, { missing: [], unexpected: [] })
})

test('running the migrations again changes nothing', async () => {
  const client = await app.pool.connect()
  try {
    const { applied } = await migrate(pgClientAdapter(client), await loadMigrations())
    assert.deepEqual(applied, [])
  } finally {
    client.release()
  }
})
