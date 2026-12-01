import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { rm } from 'node:fs/promises'

// Set before env.js loads (hence the dynamic imports), so the provider writes
// to a throwaway outbox and never to server/data/dev-outbox.db.
const outboxPath = path.join(tmpdir(), `mail-test-outbox-${process.pid}.db`)
process.env.DATABASE_PATH = outboxPath

let sendEmail, logProvider, logger, env, getDevOutboxDb

before(async () => {
  ;({ sendEmail } = await import('./index.js'))
  ;({ logProvider } = await import('./providers/logProvider.js'))
  ;({ logger } = await import('../../lib/logger.js'))
  ;({ env } = await import('../../config/env.js'))
  ;({ getDevOutboxDb } = await import('../../db/devOutboxDb.js'))
})

after(async () => {
  // Windows keeps the open SQLite file locked; it's in the temp folder anyway.
  await rm(outboxPath, { force: true }).catch(() => {})
})

const MESSAGE = {
  to: 'ada@example.com',
  subject: 'Verify your email address',
  body: 'Visit http://localhost:5173/verify-email?token=secret-token-123',
}

// Everything the code passed to the logger, as one string.
function logged(spy) {
  return JSON.stringify(spy.mock.calls.map((call) => call.arguments))
}

test('a failing provider never rejects, so it cannot crash the process', async (t) => {
  const errors = t.mock.method(logger, 'error')
  const unhandled = []
  const onUnhandled = (reason) => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandled)
  try {
    const asyncFail = { name: 'fake', send: async () => { throw new Error('Resend is down') } }
    const syncFail = { name: 'fake', send: () => { throw new Error('thrown before any await') } }

    // Called the way auth.routes.js calls it: no await, no catch.
    sendEmail(MESSAGE, asyncFail)
    sendEmail(MESSAGE, syncFail)
    await new Promise((resolve) => setTimeout(resolve, 20))

    assert.deepEqual(unhandled, [])
    assert.equal(errors.mock.callCount(), 2)
    // The order isn't fixed: the synchronous throw settles a microtask sooner.
    const messages = errors.mock.calls.map((call) => call.arguments[0].err.message).sort()
    assert.deepEqual(messages, ['Resend is down', 'thrown before any await'])
    for (const call of errors.mock.calls) {
      const [fields, msg] = call.arguments
      assert.equal(msg, 'email sending failed')
      assert.equal(fields.subject, MESSAGE.subject)
    }
    assert.ok(!logged(errors).includes('ada@example.com'))
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})

test('the dev provider saves to the outbox but never logs the body or the address', async (t) => {
  const info = t.mock.method(logger, 'info')
  await logProvider.send(MESSAGE)

  const row = getDevOutboxDb().prepare('SELECT * FROM dev_outbox_emails ORDER BY id DESC LIMIT 1').get()
  assert.equal(row.body, MESSAGE.body, 'the link is still readable through /dev/outbox')

  assert.equal(info.mock.callCount(), 1)
  const text = logged(info)
  assert.ok(!text.includes('secret-token-123'), 'token leaked into the log')
  assert.ok(!text.includes('ada@example.com'), 'address leaked into the log')
})

test('in production without Resend nothing is delivered, and the log says so', async (t) => {
  const warn = t.mock.method(logger, 'warn')
  const before = getDevOutboxDb().prepare('SELECT count(*) AS n FROM dev_outbox_emails').get().n
  const original = env.nodeEnv
  env.nodeEnv = 'production'
  try {
    await logProvider.send(MESSAGE)
  } finally {
    env.nodeEnv = original
  }
  assert.equal(getDevOutboxDb().prepare('SELECT count(*) AS n FROM dev_outbox_emails').get().n, before)
  assert.match(warn.mock.calls[0].arguments[1], /not sent/)
  assert.ok(!logged(warn).includes('secret-token-123'))
})

test('a .invalid address never reaches the provider, in any letter case', async (t) => {
  const info = t.mock.method(logger, 'info')
  for (const to of ['demo-abc@demo.invalid', 'X@DEMO.INVALID', ' someone@example.invalid ']) {
    const provider = { name: 'fake', send: t.mock.fn(async () => {}) }
    await sendEmail({ ...MESSAGE, to }, provider)
    assert.equal(provider.send.mock.callCount(), 0, to)
  }
  assert.ok(!logged(info).includes('demo-abc@demo.invalid'), 'address leaked into the log')
})

test('a normal address still reaches the provider', async (t) => {
  const provider = { name: 'fake', send: t.mock.fn(async () => {}) }
  await sendEmail({ ...MESSAGE, to: 'ada@invalid-domain.example' }, provider)
  assert.equal(provider.send.mock.callCount(), 1)
})
