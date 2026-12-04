import { Router } from 'express'
import { deleteExpiredDemoUsers } from '../db/usersRepository.js'
import { requireCleanupSecret } from '../middleware/requireCleanupSecret.js'
import { logger } from '../lib/logger.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const router = Router()

// Called every hour by .github/workflows/cleanup-demo.yml. Expired demo
// accounts already can't sign in (see getSessionUser); this frees the rows.
// Safe to call any number of times: a second call just deletes 0.
router.post(
  '/internal/cleanup-demo',
  requireCleanupSecret,
  asyncHandler(async (req, res) => {
    const deleted = await deleteExpiredDemoUsers()
    logger.info({ deleted }, 'deleted expired demo accounts')
    res.json({ deleted })
  }),
)

export default router
