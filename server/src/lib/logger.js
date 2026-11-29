import { AsyncLocalStorage } from 'node:async_hooks'
import pino from 'pino'
import { env } from '../config/env.js'

// Holds the current request's id while that request is being handled, so a
// log line from deep inside a service (which never sees req) still carries
// it. lib/requestLogger.js starts the context for each request.
export const requestContext = new AsyncLocalStorage()

// Second line of defence. The first is that request logs are built from an
// allow-list (lib/requestLogger.js) and never include headers or bodies.
// These paths catch a secret that someone logs by accident later.
const SECRET_KEYS = [
  'password',
  'passwordHash',
  'password_hash',
  'token',
  'apiKey',
  'authorization',
  'cookie',
  'databaseUrl',
  'connectionString',
]
export const REDACT_PATHS = [
  ...SECRET_KEYS,
  ...SECRET_KEYS.map((key) => `*.${key}`),
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
]
export const REDACTED = '[redacted]'

const VALID_LEVELS = new Set([...Object.keys(pino.levels.values), 'silent'])

// LOG_LEVEL wins. Without it: silent under tests, info everywhere else. An
// unknown LOG_LEVEL (a typo on Render) falls back to info rather than
// crashing the server on start, and the logger says so.
export function resolveLevel({ logLevel, nodeEnv, underTestRunner }) {
  if (logLevel) return VALID_LEVELS.has(logLevel) ? logLevel : 'info'
  return nodeEnv === 'test' || underTestRunner ? 'silent' : 'info'
}

export function createLogger({ level, pretty = false, destination } = {}) {
  const options = {
    level,
    redact: { paths: REDACT_PATHS, censor: REDACTED },
    timestamp: pino.stdTimeFunctions.isoTime,
    mixin() {
      const requestId = requestContext.getStore()?.requestId
      return requestId ? { request_id: requestId } : {}
    },
  }
  if (destination) return pino(options, destination)
  // pino-pretty is a dev dependency: only loaded outside production.
  if (pretty) {
    return pino({
      ...options,
      transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' } },
    })
  }
  return pino(options)
}

const level = resolveLevel(env)
export const logger = createLogger({
  level,
  // Production writes one JSON object per line, which Render's log search reads.
  pretty: env.nodeEnv !== 'production' && level !== 'silent',
})

if (env.logLevel && env.logLevel !== level) {
  logger.warn({ logLevel: env.logLevel }, 'Unknown LOG_LEVEL, using info')
}
