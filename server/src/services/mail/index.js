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

// .invalid is reserved and can never receive mail (RFC 2606); demo accounts
// use it on purpose. Handing such an address to Resend only earns bounces,
// which hurt the sender's reputation for real users' emails.
export function isUndeliverable(to) {
  return typeof to === 'string' && /\.invalid$/i.test(to.trim())
}

// Callers don't await this (a slow provider shouldn't slow down sign-up), so
// it must never reject: an unhandled rejection crashes the whole Node
// process. A failure is logged instead; the user can ask for a new email.
export function sendEmail(message, provider = getMailProvider()) {
  // Every email in the app passes here, so this one check covers all routes.
  // The address stays out of the log, like everywhere else.
  if (isUndeliverable(message.to)) {
    logger.info({ subject: message.subject }, 'email not sent: .invalid address')
    return Promise.resolve()
  }
  return Promise.resolve()
    .then(() => provider.send(message))
    .catch((err) => {
      logger.error({ err, provider: provider.name, subject: message.subject }, 'email sending failed')
      reportError(err)
    })
}
