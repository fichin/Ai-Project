import { env } from '../config/env.js'
import { SESSION_COOKIE_NAME, SESSION_TTL_DAYS } from '../config/auth.js'

// In production the frontend and API are on different domains, so the
// browser only sends the session cookie back cross-site if it's
// `sameSite: 'none'` — which itself requires `secure: true`. Locally
// they share `localhost` over plain HTTP, where `secure` would drop the
// cookie entirely, so dev keeps the original `lax`/non-secure behavior.
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
  secure: env.nodeEnv === 'production',
  maxAge: SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
  path: '/',
}

// expiresAt: a demo account's cookie must not outlive the account.
export function setSessionCookie(res, token, { expiresAt } = {}) {
  const options = expiresAt
    ? { ...SESSION_COOKIE_OPTIONS, maxAge: Math.max(0, expiresAt.getTime() - Date.now()) }
    : SESSION_COOKIE_OPTIONS
  res.cookie(SESSION_COOKIE_NAME, token, options)
}

// The only user fields the browser ever sees. Never the password hash.
export function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    emailVerified: Boolean(user.email_verified_at),
    avatarId: user.avatar_id ?? null,
    isDemo: Boolean(user.is_demo),
    expiresAt: user.expires_at ?? null,
  }
}
