import { Router } from 'express'
import { getDevOutboxDb } from '../db/devOutboxDb.js'

const router = Router()

// Only mounted outside production (see app.js) — lets local testing read
// back "sent" verification/reset emails without a real mail provider.
router.get('/dev/outbox', (req, res) => {
  const { to } = req.query

  const rows =
    typeof to === 'string' && to.length > 0
      ? getDevOutboxDb()
          .prepare('SELECT * FROM dev_outbox_emails WHERE to_email = ? ORDER BY created_at DESC LIMIT 20')
          .all(to.trim().toLowerCase())
      : getDevOutboxDb().prepare('SELECT * FROM dev_outbox_emails ORDER BY created_at DESC LIMIT 20').all()

  res.json(rows)
})

// Throws on purpose, to check the whole error path end to end: the 500
// answer, the error log line, and (with SENTRY_DSN set) the Sentry event
// tagged with this request's id. Like everything in this file, it doesn't
// exist in production: app.js never mounts this router there.
router.get('/dev/sentry-test', () => {
  throw new Error('Sentry test error from GET /api/dev/sentry-test')
})

export default router
