// The hourly cleanup of expired demo accounts, over real HTTP.
// CLEANUP_SECRET is pinned in helpers/env.js.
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

const SECRET = 'test-cleanup-secret'

function cleanup(headers = { 'x-cleanup-secret': SECRET }) {
  return fetch(`${app.baseUrl}/internal/cleanup-demo`, { method: 'POST', headers })
}

// A demo visitor who also used the app: their own project, a chat, a theme.
async function activeDemoVisitor() {
  const visitor = app.client()
  const { body } = await visitor.request('POST', '/demo')
  await visitor.request('POST', '/projects', { name: 'Typed by the visitor' })
  await visitor.request('POST', '/chat', { message: 'hello' })
  await visitor.request('PATCH', '/preferences', { theme: 'dark' })
  // New demos have no agents (retired in PR 13b), but one created before
  // that still does until it expires: the cleanup must delete those too.
  await app.pool.query(`INSERT INTO agents (user_id, name) VALUES ($1, 'Seeded before PR 13b')`, [body.user.id])
  return { ...visitor, id: body.user.id }
}

const expire = (userId) =>
  app.pool.query(`UPDATE users SET expires_at = now() - interval '1 minute' WHERE id = $1`, [userId])

// Every table that holds a user's rows; messages hang off conversations.
async function rowsOwnedBy(userId) {
  const q = async (sql) => (await app.pool.query(sql, [userId])).rows[0].n
  const counts = {}
  for (const table of ['sessions', 'email_verification_tokens', 'password_reset_tokens', 'projects', 'agents',
    'conversations', 'activity_events', 'notifications', 'user_preferences', 'job_postings', 'applications',
    'documents', 'analyses', 'helper_runs']) {
    counts[table] = await q(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`)
  }
  // Append-only, but a cascade from a deleted user must still remove them.
  counts.application_events = await q(
    'SELECT count(*)::int AS n FROM application_events e JOIN applications a ON a.id = e.application_id WHERE a.user_id = $1',
  )
  counts.messages = await q(
    'SELECT count(*)::int AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.user_id = $1',
  )
  counts.users = await q('SELECT count(*)::int AS n FROM users WHERE id = $1')
  return counts
}

const allZero = (counts) => Object.values(counts).every((n) => n === 0)

test('an expired demo account is deleted together with everything it owns', async () => {
  const visitor = await activeDemoVisitor()
  const before = await rowsOwnedBy(visitor.id)
  for (const table of ['sessions', 'projects', 'agents', 'conversations', 'messages', 'activity_events',
    'notifications', 'user_preferences', 'job_postings', 'applications', 'application_events', 'documents',
    'analyses', 'helper_runs']) {
    assert.ok(before[table] > 0, `the visitor has rows in ${table} before the cleanup`)
  }

  await expire(visitor.id)
  const res = await cleanup()
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { deleted: 1 })

  const afterCleanup = await rowsOwnedBy(visitor.id)
  assert.ok(allZero(afterCleanup), JSON.stringify(afterCleanup))
})

test('live demo accounts and real accounts are left alone', async () => {
  const expired = await activeDemoVisitor()
  const live = await activeDemoVisitor()
  const real = await app.signedInUser()
  await real.request('POST', '/projects', { name: 'Real work' })
  const { id: realId } = (await real.request('GET', '/auth/me')).body.user
  await expire(expired.id)

  const liveBefore = await rowsOwnedBy(live.id)
  const realBefore = await rowsOwnedBy(realId)
  assert.deepEqual(await (await cleanup()).json(), { deleted: 1 })

  assert.deepEqual(await rowsOwnedBy(live.id), liveBefore)
  assert.deepEqual(await rowsOwnedBy(realId), realBefore)
  assert.equal((await live.request('GET', '/projects')).status, 200)
  assert.equal((await real.request('GET', '/projects')).status, 200)
})

test('running it again deletes nothing', async () => {
  const visitor = await activeDemoVisitor()
  await expire(visitor.id)
  assert.deepEqual(await (await cleanup()).json(), { deleted: 1 })
  assert.deepEqual(await (await cleanup()).json(), { deleted: 0 })
})

test('a wrong or missing secret gets 401 and deletes nothing', async () => {
  const visitor = await activeDemoVisitor()
  await expire(visitor.id)

  for (const headers of [{}, { 'x-cleanup-secret': '' }, { 'x-cleanup-secret': 'wrong' },
    { 'x-cleanup-secret': `${SECRET}x` }]) {
    const res = await cleanup(headers)
    assert.equal(res.status, 401, JSON.stringify(headers))
    assert.deepEqual(await res.json(), { error: 'Unauthorized' })
  }
  assert.equal((await rowsOwnedBy(visitor.id)).users, 1)
})

test('a demo visitor session is not enough: it is the secret or nothing', async () => {
  const visitor = await activeDemoVisitor()
  assert.equal((await visitor.request('POST', '/internal/cleanup-demo')).status, 401)
})

// The users_demo_expiry CHECK already stops a real user from having an
// expiry. This proves the DELETE also refuses them on its own, should the
// CHECK ever be dropped or changed.
test('the cleanup filters on is_demo itself, not only on the CHECK constraint', async () => {
  const real = await app.signedInUser()
  const { id } = (await real.request('GET', '/auth/me')).body.user
  await app.pool.query('ALTER TABLE users DROP CONSTRAINT users_demo_expiry')
  try {
    await expire(id)
    assert.deepEqual(await (await cleanup()).json(), { deleted: 0 })
    assert.equal((await rowsOwnedBy(id)).users, 1)
  } finally {
    await app.pool.query('UPDATE users SET expires_at = NULL WHERE id = $1', [id])
    await app.pool.query(
      'ALTER TABLE users ADD CONSTRAINT users_demo_expiry CHECK (is_demo = (expires_at IS NOT NULL))',
    )
  }
})
