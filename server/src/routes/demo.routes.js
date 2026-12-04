import { Router } from 'express'
import { randomBytes } from 'node:crypto'
import { withTransaction } from '../db/postgresClient.js'
import { countLiveDemoUsers, createDemoUser } from '../db/usersRepository.js'
import { createSession } from '../db/sessionsRepository.js'
import { seedDemoUser } from '../seed/demoSeed.js'
import { DEMO_TTL_HOURS } from '../config/auth.js'
import { env } from '../config/env.js'
import { demoLimiter } from '../middleware/rateLimiters.js'
import { setSessionCookie, toPublicUser } from '../lib/session.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const router = Router()

// Any fixed number works, as long as nothing else in the app uses it.
const DEMO_SIGNUP_LOCK = 8_000_001

export const DEMO_FULL_MESSAGE = 'The demo is full right now. Please try again later.'

// Seconds until the oldest live demo account expires and frees its slot.
function secondsUntil(date, now = Date.now()) {
  return Math.max(1, Math.ceil((new Date(date).getTime() - now) / 1000))
}

// "Try the demo": a fresh account with sample data for every visitor, so no
// one sees what another visitor typed. Public on purpose (no requireAuth).
router.post(
  '/demo',
  demoLimiter,
  asyncHandler(async (req, res) => {
    // .invalid is reserved (RFC 2606): this address can never receive mail.
    // Random, so ids or emails of other demo users can't be guessed from it.
    const email = `demo-${randomBytes(9).toString('hex')}@demo.invalid`
    const expiresAt = new Date(Date.now() + DEMO_TTL_HOURS * 60 * 60 * 1000)

    // User, sample data and session together, or none of them.
    const result = await withTransaction(async (client) => {
      // Without this, two visitors arriving together could both count 49
      // and both get in. The lock makes demo sign-ups take turns; Postgres
      // releases it by itself at COMMIT or ROLLBACK.
      await client.query('SELECT pg_advisory_xact_lock($1)', [DEMO_SIGNUP_LOCK])
      const live = await countLiveDemoUsers(client)
      if (live.count >= env.maxLiveDemoUsers) {
        return { full: true, nextExpiry: live.nextExpiry }
      }

      const user = await createDemoUser(client, { email, expiresAt })
      await seedDemoUser(client, user.id)
      const token = await createSession(user.id, { db: client, expiresAt })
      return { user, token }
    })

    // 503, not 429: the visitor did nothing wrong, the demo is just full.
    if (result.full) {
      res.set('Retry-After', String(secondsUntil(result.nextExpiry)))
      return res.status(503).json({ error: DEMO_FULL_MESSAGE })
    }

    setSessionCookie(res, result.token, { expiresAt })
    res.status(201).json({ user: toPublicUser(result.user) })
  }),
)

export default router
