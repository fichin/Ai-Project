import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import { createLogger } from './logger.js'
import { requestLogger, requestIdFrom } from './requestLogger.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// A tiny app with the real middleware and a logger whose output we can read.
async function start(routes) {
  const lines = []
  const log = createLogger({ level: 'debug', destination: { write: (line) => lines.push(line) } })
  const app = express()
  app.use(requestLogger({ log }))
  routes(app, log)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = `http://127.0.0.1:${server.address().port}`
  // The request line is written on 'close', just after the client has its
  // answer. Wait for it instead of sleeping a fixed time: under a busy test
  // run a fixed sleep is sometimes too short, and the test turns flaky.
  async function waitForRequestLines(count) {
    const deadline = Date.now() + 2000
    while (lines.filter((line) => JSON.parse(line).status !== undefined).length < count) {
      if (Date.now() > deadline) throw new Error(`expected ${count} request line(s), got: ${lines.join('')}`)
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }
  let requests = 0
  return {
    url,
    lines,
    entries: () => lines.map((line) => JSON.parse(line)),
    get: async (path, headers = {}) => {
      requests += 1
      const expected = requests
      const res = await fetch(url + path, { headers })
      await res.text()
      await waitForRequestLines(expected)
      return res
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

const ok = (app) => app.get('/api/projects', (req, res) => res.json({ ok: true }))

test('creates an id when none is sent, and returns it in the response header', async () => {
  const app = await start(ok)
  try {
    const res = await app.get('/api/projects')
    assert.match(res.headers.get('x-request-id'), UUID)
    assert.equal(app.entries()[0].request_id, res.headers.get('x-request-id'))
  } finally {
    await app.close()
  }
})

test('reuses a safe incoming X-Request-Id', async () => {
  const app = await start(ok)
  try {
    const res = await app.get('/api/projects', { 'X-Request-Id': 'vercel-abc.123_x' })
    assert.equal(res.headers.get('x-request-id'), 'vercel-abc.123_x')
    assert.equal(app.entries()[0].request_id, 'vercel-abc.123_x')
  } finally {
    await app.close()
  }
})

test('an unsafe incoming id is replaced with a fresh one', () => {
  assert.match(requestIdFrom('!!!'), UUID)
  assert.match(requestIdFrom(''), UUID)
  assert.match(requestIdFrom(undefined), UUID)
})

test('an id that is only partly safe is replaced too (newline, too long, spaces)', () => {
  // Starts with safe characters, then forges a second log line.
  assert.match(requestIdFrom('abc\n{"level":30,"msg":"admin logged in"}'), UUID)
  assert.match(requestIdFrom('a'.repeat(65)), UUID)
  assert.match(requestIdFrom('has space'), UUID)
  assert.equal(requestIdFrom('a'.repeat(64)), 'a'.repeat(64))
})

test('one line per request: method, path without query, status, duration, nothing else', async () => {
  const app = await start(ok)
  try {
    await app.get('/api/projects?to=ada@example.com&token=secret-token', {
      Cookie: 'session_token=secret-cookie',
      Authorization: 'Bearer secret-bearer',
    })
    assert.equal(app.lines.length, 1)
    const [entry] = app.entries()
    assert.equal(entry.method, 'GET')
    assert.equal(entry.path, '/api/projects')
    assert.equal(entry.status, 200)
    assert.equal(typeof entry.duration_ms, 'number')
    assert.equal(entry.msg, 'GET /api/projects 200')
    const text = app.lines.join('')
    for (const leak of ['ada@example.com', 'secret-token', 'secret-cookie', 'secret-bearer']) {
      assert.ok(!text.includes(leak), `leaked: ${leak}`)
    }
  } finally {
    await app.close()
  }
})

test('the level follows the outcome; health checks are debug', async () => {
  const app = await start((a) => {
    a.get('/api/ok', (req, res) => res.sendStatus(200))
    a.get('/api/missing', (req, res) => res.sendStatus(404))
    a.get('/api/broken', (req, res) => res.sendStatus(500))
    a.get('/api/health', (req, res) => res.sendStatus(200))
  })
  try {
    for (const path of ['/api/ok', '/api/missing', '/api/broken', '/api/health']) await app.get(path)
    // pino levels: debug 20, info 30, warn 40, error 50
    assert.deepEqual(app.entries().map((e) => [e.path, e.level]), [
      ['/api/ok', 30],
      ['/api/missing', 40],
      ['/api/broken', 50],
      ['/api/health', 20],
    ])
  } finally {
    await app.close()
  }
})

test('lines logged while handling a request carry its id, even with requests overlapping', async () => {
  const app = await start((a, log) => {
    a.get('/api/slow/:name', async (req, res) => {
      log.info('before wait')
      await new Promise((resolve) => setTimeout(resolve, req.params.name === 'a' ? 60 : 10))
      // A service deep inside never sees req, yet this line must still be tagged.
      log.info({ name: req.params.name }, 'after wait')
      res.sendStatus(200)
    })
  })
  try {
    await Promise.all([
      app.get('/api/slow/a', { 'X-Request-Id': 'req-a' }),
      app.get('/api/slow/b', { 'X-Request-Id': 'req-b' }),
    ])
    const after = app.entries().filter((e) => e.msg === 'after wait')
    assert.deepEqual(after.map((e) => [e.name, e.request_id]).sort(), [['a', 'req-a'], ['b', 'req-b']])
    // Mixin and explicit field must not produce the key twice in the raw JSON.
    for (const line of app.lines) assert.equal(line.split('"request_id"').length - 1, 1, line)
  } finally {
    await app.close()
  }
})

test('outside a request there is no request_id', () => {
  const lines = []
  const log = createLogger({ level: 'info', destination: { write: (line) => lines.push(line) } })
  log.info('server started')
  assert.equal(JSON.parse(lines[0]).request_id, undefined)
})
