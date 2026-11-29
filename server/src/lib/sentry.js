import { requestContext } from './logger.js'

// Loaded only when SENTRY_DSN is set: the SDK takes about 1.5 s to import,
// which every start and every test would pay for nothing. Without a DSN the
// Sentry code is not even in memory.
let Sentry = null

// Expected outcomes, not bugs: the demo's daily AI quota being used up is a
// 503 by design. Reporting it would bury real errors and spend the free quota.
const EXPECTED_ERRORS = new Set(['GlobalAiQuotaError'])

// Only server faults (5xx) are worth waking someone for. A wrong password, a
// missing project or a rate limit is the app working as designed.
export function shouldReport(err, status) {
  return status >= 500 && !EXPECTED_ERRORS.has(err?.name)
}

const EMAIL = /[^\s@"'<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g
const scrubText = (text) => (typeof text === 'string' ? text.replace(EMAIL, '[email]') : text)

// Runs on every event before it leaves the server. No request body, cookies,
// headers, query string or user: they can hold passwords, tokens and emails.
// Error messages are scrubbed too, because Postgres puts values in them
// ("Key (email)=(ada@example.com) already exists").
export function scrubEvent(event) {
  if (event.request) {
    event.request = { method: event.request.method, url: event.request.url?.split('?')[0] }
  }
  delete event.user
  event.message = scrubText(event.message)
  for (const exception of event.exception?.values ?? []) {
    exception.value = scrubText(exception.value)
  }
  for (const breadcrumb of event.breadcrumbs ?? []) {
    breadcrumb.message = scrubText(breadcrumb.message)
    delete breadcrumb.data
  }
  return event
}

export async function initSentry({ dsn, environment, release, transport }) {
  if (!dsn) return false
  Sentry = await import('@sentry/node')
  Sentry.init({
    dsn,
    environment,
    release,
    // No IP addresses, cookies or user data attached automatically.
    sendDefaultPii: false,
    // Errors only, no performance tracing: stays inside the free quota.
    tracesSampleRate: 0,
    beforeSend: scrubEvent,
    // Sentry's default keeps the process running after an unhandled
    // rejection; plain Node crashes. strict reports it, flushes, then exits
    // (Render restarts us), so production fails the same way as development
    // and a process in an unknown state stops serving users.
    integrations: [Sentry.onUnhandledRejectionIntegration({ mode: 'strict' })],
    ...(transport && { transport }),
  })
  return true
}

// requestId defaults to the current request's (see lib/logger.js), so code
// that never sees req, like sendEmail, still gets tagged.
export function reportError(err, { requestId = requestContext.getStore()?.requestId, status = 500 } = {}) {
  if (!Sentry || !shouldReport(err, status)) return
  Sentry.withScope((scope) => {
    // The bridge to the logs: search Render's logs for this id.
    if (requestId) scope.setTag('request_id', requestId)
    scope.setTag('status', String(status))
    Sentry.captureException(err)
  })
}

export const flushSentry = (timeoutMs = 2000) => (Sentry ? Sentry.flush(timeoutMs) : Promise.resolve(true))
