import { createHash, timingSafeEqual } from 'node:crypto'
import { env } from '../config/env.js'

const sha256 = (value) => createHash('sha256').update(value).digest()

// A plain === stops at the first wrong character, so how long it takes
// tells an attacker how much of a guess was right. timingSafeEqual always
// compares every byte, but needs equal lengths: hashing both sides first
// gives two 32-byte values, so the secret's length doesn't leak either.
export function secretMatches(given, expected) {
  // Nothing configured means nobody gets in, not "an empty header matches".
  if (!expected || typeof given !== 'string') return false
  return timingSafeEqual(sha256(given), sha256(expected))
}

// For endpoints called by our own jobs (GitHub Actions), not by users.
export function requireCleanupSecret(req, res, next) {
  if (!secretMatches(req.get('x-cleanup-secret'), env.cleanupSecret)) {
    // Doesn't say whether the header was missing or wrong.
    return res.status(401).json({ error: 'Unauthorized' })
  }
  next()
}
