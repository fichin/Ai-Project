import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import * as Sentry from '@sentry/node'
import { initSentry, flushSentry, shouldReport, scrubEvent } from './sentry.js'
import { requestLogger } from './requestLogger.js'
import { createLogger } from './logger.js'
import { errorHandler } from '../middleware/errorHandler.js'
import { AiProviderError } from '../services/ai/AiProviderError.js'
import { GlobalAiQuotaError } from '../services/chatService.js'
import { sendEmail } from '../services/mail/index.js'

// The real SDK with a fake transport: we see exactly what would be sent to
// Sentry, with no network and no real DSN. (.invalid never resolves.)
// Built at runtime: Sentry sends a few lines of SOURCE around each stack
// frame, so a literal address next to a throw would travel as "code" and
// make this test fail for the wrong reason. We test runtime data here.
const ADA = ['ada', 'example.com'].join('@')

const sent = []
const fakeTransport = (options) =>
  Sentry.createTransport(options, async (request) => {
    const text = typeof request.body === 'string' ? request.body : new TextDecoder().decode(request.body)
    const [, itemHeader, payload] = text.split('\n')
    if (JSON.parse(itemHeader).type === 'event') sent.push(JSON.parse(payload))
    return { statusCode: 200 }
  })

let server
let baseUrl

before(async () => {
  assert.equal(await initSentry({ dsn: '' }), false, 'no DSN, no Sentry')
  await initSentry({ dsn: 'https://public@sentry.example.invalid/1', environment: 'production', release: 'abc123', transport: fakeTransport })

  const app = express()
  app.use(requestLogger({ log: createLogger({ level: 'silent' }) }))
  app.use(express.json())
  app.post('/boom', () => {
    // Like a Postgres unique-violation message: it carries the value.
    throw new Error(`Key (email)=(${ADA}) already exists.`)
  })
  app.get('/ai', () => { throw new AiProviderError('The AI provider is currently unavailable.') })
  app.get('/quota', () => { throw new GlobalAiQuotaError() })
  app.get('/teapot', () => { throw Object.assign(new Error('short and stout'), { status: 418 }) })
  app.post('/login', (req, res) => res.status(401).json({ error: 'Invalid email or password.' }))
  app.get('/missing', (req, res) => res.status(404).json({ error: 'Project not found.' }))
  app.post('/signup', (req, res) => {
    sendEmail({ to: ADA, subject: 'Verify', body: 'x' }, { name: 'fake', send: async () => { throw new Error('Resend down') } })
    res.status(201).json({ ok: true })
  })
  app.use(errorHandler)

  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve) => server.close(resolve))
  await Sentry.close(2000)
})

beforeEach(() => {
  sent.length = 0
})

async function call(method, path, { body, headers = {} } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { ...(body && { 'content-type': 'application/json' }), ...headers },
    body: body && JSON.stringify(body),
  })
  await res.text()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await flushSentry()
  return res
}

test('an unexpected 500 is reported, tagged with the request id, environment and release', async () => {
  const res = await call('POST', '/boom', { body: { password: 'x' } })
  assert.equal(res.status, 500)
  assert.equal(sent.length, 1)
  const [event] = sent
  assert.equal(event.tags.request_id, res.headers.get('x-request-id'))
  assert.equal(event.tags.status, '500')
  assert.equal(event.environment, 'production')
  assert.equal(event.release, 'abc123')
  assert.equal(event.exception.values[0].type, 'Error')
})

test('no personal data leaves the server: body, cookies, headers, query, emails', async () => {
  await call('POST', '/boom?email=bob@example.com&token=secret-token', {
    body: { email: 'carol@example.com', password: 'hunter2-password' },
    headers: { Cookie: 'session_token=secret-cookie', Authorization: 'Bearer secret-bearer' },
  })
  const text = JSON.stringify(sent)
  for (const leak of [ADA, 'bob@example.com', 'carol@example.com', 'hunter2-password',
    'secret-token', 'secret-cookie', 'secret-bearer']) {
    assert.ok(!text.includes(leak), `leaked: ${leak}`)
  }
  assert.match(sent[0].exception.values[0].value, /\(\[email\]\) already exists/)
  assert.equal(sent[0].user, undefined)
})

test('the AI provider being down (502) is reported', async () => {
  assert.equal((await call('GET', '/ai')).status, 502)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].tags.status, '502')
})

test('normal outcomes are not reported: wrong password, 404, a 4xx error, the expected quota 503', async () => {
  assert.equal((await call('POST', '/login', { body: { email: 'a@example.com', password: 'wrong' } })).status, 401)
  assert.equal((await call('GET', '/missing')).status, 404)
  assert.equal((await call('GET', '/teapot')).status, 418)
  assert.equal((await call('GET', '/quota')).status, 503)
  assert.deepEqual(sent, [])
})

test('a failed email outside the error handler is reported with its request id', async () => {
  const res = await call('POST', '/signup')
  assert.equal(res.status, 201)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].tags.request_id, res.headers.get('x-request-id'))
  assert.ok(!JSON.stringify(sent).includes(ADA))
})

test('shouldReport: 5xx only, minus the expected ones', () => {
  assert.equal(shouldReport(new Error('x'), 500), true)
  assert.equal(shouldReport(new AiProviderError('x'), 502), true)
  assert.equal(shouldReport(new GlobalAiQuotaError(), 503), false)
  assert.equal(shouldReport(new Error('x'), 404), false)
  assert.equal(shouldReport(undefined, 500), true)
})

test('scrubEvent strips request data and user, and keeps method and path', () => {
  const event = scrubEvent({
    request: { method: 'POST', url: 'https://api.example.com/api/auth/login?email=a@b.co', data: '{"password":"p"}', cookies: { s: 'c' }, headers: { cookie: 'c' }, query_string: 'email=a@b.co' },
    user: { email: 'a@b.co', ip_address: '1.2.3.4' },
    message: 'failed for a@b.co',
    breadcrumbs: [{ message: 'GET /x for a@b.co', data: { url: 'https://x/?token=t' } }],
  })
  assert.deepEqual(event.request, { method: 'POST', url: 'https://api.example.com/api/auth/login' })
  assert.equal(event.user, undefined)
  assert.equal(event.message, 'failed for [email]')
  assert.deepEqual(event.breadcrumbs, [{ message: 'GET /x for [email]' }])
})

test('strict mode: an unhandled rejection is reported first, then the process exits', async () => {
  const { spawnSync } = await import('node:child_process')
  // A separate process, because this one must keep running. Same fake
  // transport idea: print instead of sending.
  const script = `
    const { initSentry } = await import('./src/lib/sentry.js')
    const Sentry = await import('@sentry/node')
    await initSentry({ dsn: 'https://public@sentry.example.invalid/1', environment: 'test',
      transport: (o) => Sentry.createTransport(o, async (r) => {
        const t = typeof r.body === 'string' ? r.body : new TextDecoder().decode(r.body)
        if (t.includes('"type":"event"')) console.log('EVENT SENT')
        return { statusCode: 200 }
      }) })
    Promise.reject(new Error('nobody catches me'))
    setTimeout(() => { console.log('STILL RUNNING'); process.exit(0) }, 5000)
  `
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: new URL('../..', import.meta.url),
    encoding: 'utf8',
    timeout: 30_000,
  })
  assert.match(result.stdout, /EVENT SENT/)
  assert.doesNotMatch(result.stdout, /STILL RUNNING/)
  assert.notEqual(result.status, 0)
})
