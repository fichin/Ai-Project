import { getDevOutboxDb } from '../../../db/devOutboxDb.js'
import { env } from '../../../config/env.js'
import { logger } from '../../../lib/logger.js'

// No real email provider is connected. Outside production the email is saved
// to a local "outbox" (its own small SQLite file, not the app's Postgres) and
// read back at GET /api/dev/outbox (see routes/dev.routes.js).
//
// The body is never logged: it holds the verification or reset link, and
// that token would let anyone who reads the logs take over the account. The
// address is personal data, so it stays out of the logs too.
export const logProvider = {
  name: 'log',
  async send({ to, subject, body }) {
    if (env.nodeEnv === 'production') {
      // Production without RESEND_API_KEY: nothing is delivered. Say so loudly.
      logger.warn({ provider: 'log', subject }, 'email not sent: no mail provider configured')
      return
    }

    getDevOutboxDb()
      .prepare('INSERT INTO dev_outbox_emails (to_email, subject, body) VALUES (?, ?, ?)')
      .run(to, subject, body)
    logger.info({ provider: 'log', subject }, 'email saved to the dev outbox, read it at /api/dev/outbox')
  },
}
