import { Router } from 'express'
import { randomBytes } from 'node:crypto'
import { withTransaction } from '../db/postgresClient.js'
import { createDemoUser } from '../db/usersRepository.js'
import { createSession } from '../db/sessionsRepository.js'
import { seedDemoUser } from '../seed/demoSeed.js'
import { DEMO_TTL_HOURS } from '../config/auth.js'
import { setSessionCookie, toPublicUser } from '../lib/session.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const router = Router()

// "Try the demo": a fresh account with sample data for every visitor, so no
// one sees what another visitor typed. Public on purpose (no requireAuth).
router.post(
  '/demo',
  asyncHandler(async (req, res) => {
    // .invalid is reserved (RFC 2606): this address can never receive mail.
    // Random, so ids or emails of other demo users can't be guessed from it.
    const email = `demo-${randomBytes(9).toString('hex')}@demo.invalid`
    const expiresAt = new Date(Date.now() + DEMO_TTL_HOURS * 60 * 60 * 1000)

    // User, sample data and session together, or none of them.
    const { user, token } = await withTransaction(async (client) => {
      const user = await createDemoUser(client, { email, expiresAt })
      await seedDemoUser(client, user.id)
      const token = await createSession(user.id, { db: client, expiresAt })
      return { user, token }
    })

    setSessionCookie(res, token, { expiresAt })
    res.status(201).json({ user: toPublicUser(user) })
  }),
)

export default router
