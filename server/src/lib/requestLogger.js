import { randomUUID } from 'node:crypto'
import { logger as appLogger, requestContext } from './logger.js'

export const REQUEST_ID_HEADER = 'X-Request-Id'

// An incoming id is reused so one request can be followed across services
// (a proxy in front may already have set one). It is attacker-controlled, so
// only short, plain ids are accepted: no newlines or control characters to
// forge extra log lines, nothing huge to bloat the logs. ^ and $ make the
// WHOLE value match; without them one safe character would be enough.
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/

export function requestIdFrom(incoming) {
  return typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID()
}

// Health checks run on a schedule and would bury real traffic at info.
function levelFor(path, status) {
  if (path.startsWith('/api/health')) return 'debug'
  if (status >= 500) return 'error'
  if (status >= 400) return 'warn'
  return 'info'
}

// One line per request, built from an allow-list: method, path without the
// query string (it can carry emails or tokens), status, duration, id.
// Never headers, cookies or bodies.
export function requestLogger({ log = appLogger } = {}) {
  return (req, res, next) => {
    const requestId = requestIdFrom(req.get(REQUEST_ID_HEADER))
    req.id = requestId
    res.setHeader(REQUEST_ID_HEADER, requestId)
    const start = process.hrtime.bigint()

    // 'close' fires for finished and for aborted responses alike.
    res.on('close', () => {
      const path = req.originalUrl.split('?')[0]
      const status = res.statusCode
      const fields = {
        request_id: requestId,
        method: req.method,
        path,
        status,
        duration_ms: Math.round(Number(process.hrtime.bigint() - start) / 1e5) / 10,
      }
      if (!res.writableFinished) {
        log.warn({ ...fields, aborted: true }, 'request aborted by the client')
      } else {
        log[levelFor(path, status)](fields, `${req.method} ${path} ${status}`)
      }
    })

    requestContext.run({ requestId }, next)
  }
}
