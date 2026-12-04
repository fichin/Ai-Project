// What a demo account may not do with its login details, and the proof that
// real accounts are unaffected.
import { startTestApp } from './helpers/app.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createResetToken } from '../src/db/passwordResetRepository.js'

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
  const { body } = await visitor.request('POST', '/demo')
  return Object.assign(visitor, { user: body.user })
}

// The dev outbox isn't emptied between tests, so count before and after.
async function outboxFor(email) {
  const res = await fetch(`${app.baseUrl}/dev/outbox?to=${encodeURIComponent(email)}`)
  return (await res.json()).length
}

async function tokenRows(table, userId) {
  const { rows } = await app.pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [userId])
  return rows[0].n
}

test('forgot-password for a demo account: the generic answer, no token, no email', async () => {
  const { user } = await demoVisitor()
  const res = await app.client().request('POST', '/auth/forgot-password', { email: user.email })

  assert.equal(res.status, 200)
  const unknown = await app.client().request('POST', '/auth/forgot-password', { email: 'nobody@example.com' })
  assert.deepEqual(res.body, unknown.body, 'same answer as for an email with no account')
  assert.equal(await tokenRows('password_reset_tokens', user.id), 0)
  assert.equal(await outboxFor(user.email), 0)
})

test('resend-verification for a demo account: the generic answer, no token, no email', async () => {
  const { user } = await demoVisitor()
  const res = await app.client().request('POST', '/auth/resend-verification', { email: user.email })

  assert.equal(res.status, 200)
  const unknown = await app.client().request('POST', '/auth/resend-verification', { email: 'nobody@example.com' })
  assert.deepEqual(res.body, unknown.body)
  assert.equal(await tokenRows('email_verification_tokens', user.id), 0)
  assert.equal(await outboxFor(user.email), 0)
})

test('nobody can register with a .invalid address', async () => {
  const res = await app.client().request('POST', '/auth/register', {
    email: 'demo-0123456789abcdef01@demo.invalid',
    password: 'long enough password',
    name: 'Mallory',
  })
  assert.equal(res.status, 400)
  assert.equal(res.body.error, 'Please use a real email address.')
  const { rows } = await app.pool.query(`SELECT count(*)::int AS n FROM users WHERE email LIKE '%.invalid'`)
  assert.equal(rows[0].n, 0)
})

// Register normalizes (trim + lowercase) before saving, so the check must
// catch every spelling that ends up as a .invalid address.
test('the .invalid check at register catches upper case and surrounding spaces too', async () => {
  for (const email of ['X@DEMO.INVALID', 'x@demo.invalid ', ' Mallory@Example.Invalid']) {
    const res = await app.client().request('POST', '/auth/register', {
      email,
      password: 'long enough password',
      name: 'Mallory',
    })
    assert.equal(res.status, 400, JSON.stringify(email))
    assert.equal(res.body.error, 'Please use a real email address.')
  }
  const { rows } = await app.pool.query(`SELECT count(*)::int AS n FROM users WHERE email LIKE '%.invalid'`)
  assert.equal(rows[0].n, 0)
})

test('a reset token for a demo account is refused with 403, and nothing changes', async () => {
  const visitor = await demoVisitor()
  const token = await createResetToken(visitor.user.id)

  const res = await app.client().request('POST', '/auth/reset-password', { token, password: 'a new password' })
  assert.equal(res.status, 403)
  assert.equal(res.body.error, "Demo accounts can't change this. Create a free account to keep your work.")

  const { rows } = await app.pool.query('SELECT password_hash FROM users WHERE id = $1', [visitor.user.id])
  assert.equal(rows[0].password_hash, null)
  assert.equal(await tokenRows('password_reset_tokens', visitor.user.id), 0, 'the token is used up')
  assert.equal((await visitor.request('GET', '/auth/me')).status, 200, 'the visitor is still signed in')
})

test('a demo account can change its name and avatar, but not its email', async () => {
  const visitor = await demoVisitor()
  const renamed = await visitor.request('PATCH', '/auth/me', { name: 'Ada', email: 'ada@example.com' })
  assert.equal(renamed.status, 200)
  assert.equal(renamed.body.user.name, 'Ada')
  assert.equal(renamed.body.user.email, visitor.user.email)

  const onlyEmail = await visitor.request('PATCH', '/auth/me', { email: 'ada@example.com' })
  assert.equal(onlyEmail.status, 400)
  assert.equal((await visitor.request('GET', '/auth/me')).body.user.email, visitor.user.email)
})

test('a real account still gets its reset email and can reset its password', async () => {
  const user = await app.signedInUser()
  const before = await outboxFor(user.email)

  const res = await app.client().request('POST', '/auth/forgot-password', { email: user.email })
  assert.equal(res.status, 200)
  assert.equal(await outboxFor(user.email), before + 1)

  const token = await app.tokenFromOutbox(user.email, 'reset-password')
  const reset = await app.client().request('POST', '/auth/reset-password', { token, password: 'a new password' })
  assert.equal(reset.status, 200)
  const login = await app.client().request('POST', '/auth/login', { email: user.email, password: 'a new password' })
  assert.equal(login.status, 200)
})
