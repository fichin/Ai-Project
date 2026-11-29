import { env } from '../../config/env.js'
import { logProvider } from './providers/logProvider.js'
import { resendProvider } from './providers/resendProvider.js'
import { logger } from '../../lib/logger.js'
import { reportError } from '../../lib/sentry.js'

// Mirrors the AI provider factory: a single switch point. Real emails only
// go out once RESEND_API_KEY is set AND the app is running in production —
// local/dev environments always keep the console-log + dev-outbox provider
// regardless of whether a key happens to be set, so local workflow (reading
// verification/reset links back out of the dev outbox) never changes.
export function getMailProvider() {
  if (env.resendApiKey && env.nodeEnv === 'production') {
    return resendProvider
  }

  return logProvider
}

// Callers don't await this (a slow provider shouldn't slow down sign-up), so
// it must never reject: an unhandled rejection crashes the whole Node
// process. A failure is logged instead; the user can ask for a new email.
export function sendEmail(message, provider = getMailProvider()) {
  return Promise.resolve()
    .then(() => provider.send(message))
    .catch((err) => {
      logger.error({ err, provider: provider.name, subject: message.subject }, 'email sending failed')
      reportError(err)
    })
}
