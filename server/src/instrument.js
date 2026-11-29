// Imported first by server.js, so Sentry is ready before any other code runs
// and can see errors thrown while the app starts.
import { env } from './config/env.js'
import { initSentry } from './lib/sentry.js'
import { logger } from './lib/logger.js'

if (await initSentry({ dsn: env.sentryDsn, environment: env.nodeEnv, release: env.release })) {
  // Never log the DSN itself.
  logger.info({ environment: env.nodeEnv, release: env.release ?? 'unknown' }, 'Sentry error tracking on')
}
