import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLogger, resolveLevel, logger, REDACTED } from './logger.js'
import { env } from '../config/env.js'

// Captures exactly what pino would write to stdout.
function capture(level = 'debug') {
  const lines = []
  const log = createLogger({ level, destination: { write: (line) => lines.push(line) } })
  return { log, lines, text: () => lines.join('') }
}

test('LOG_LEVEL wins; otherwise silent under tests and info elsewhere', () => {
  assert.equal(resolveLevel({ logLevel: 'debug', nodeEnv: 'test', underTestRunner: true }), 'debug')
  assert.equal(resolveLevel({ logLevel: '', nodeEnv: 'test', underTestRunner: false }), 'silent')
  assert.equal(resolveLevel({ logLevel: '', nodeEnv: 'development', underTestRunner: true }), 'silent')
  assert.equal(resolveLevel({ logLevel: '', nodeEnv: 'development', underTestRunner: false }), 'info')
  assert.equal(resolveLevel({ logLevel: '', nodeEnv: 'production', underTestRunner: false }), 'info')
})

test('an unknown LOG_LEVEL falls back to info instead of crashing on start', () => {
  assert.equal(resolveLevel({ logLevel: 'verbose', nodeEnv: 'production', underTestRunner: false }), 'info')
})

test('the app logger follows the same rule (silent here unless LOG_LEVEL is set)', () => {
  assert.equal(logger.level, resolveLevel(env))
})

test('each line is one JSON object with an ISO time, a level and a message', () => {
  const { log, lines } = capture()
  log.info({ userId: 7 }, 'project created')
  const line = JSON.parse(lines[0])
  assert.equal(line.msg, 'project created')
  assert.equal(line.userId, 7)
  assert.equal(line.level, 30)
  assert.ok(!Number.isNaN(Date.parse(line.time)))
  assert.equal(lines.length, 1)
})

test('secrets are redacted, at the top level and one level down', () => {
  const secrets = {
    password: 'hunter2-password',
    token: 'tok_reset_123',
    apiKey: 'sk-ant-secret',
    cookie: 'session_token=abc123',
    authorization: 'Bearer xyz789',
    databaseUrl: 'postgresql://postgres:dbpass@db.ref.supabase.co/postgres',
  }
  const { log, text } = capture()
  log.info(secrets, 'top level')
  log.info({ user: { ...secrets }, body: { password: 'nested-pass' } }, 'nested')
  log.info({ req: { headers: { authorization: 'Bearer hdr-secret', cookie: 'session_token=hdr' } } }, 'headers')
  log.info({ res: { headers: { 'set-cookie': 'session_token=set-secret' } } }, 'set-cookie')

  const output = text()
  for (const value of [...Object.values(secrets), 'nested-pass', 'hdr-secret', 'session_token=hdr', 'set-secret']) {
    assert.ok(!output.includes(value), `leaked: ${value}`)
  }
  assert.ok(output.includes(REDACTED))
})

test('errors keep their message and stack', () => {
  const { log, lines } = capture()
  log.error({ err: new Error('boom') }, 'request failed')
  const line = JSON.parse(lines[0])
  assert.equal(line.err.message, 'boom')
  assert.match(line.err.stack, /Error: boom/)
})

test('below the level, nothing is written', () => {
  const { log, lines } = capture('info')
  log.debug('health check')
  assert.equal(lines.length, 0)
})
