export const SESSION_COOKIE_NAME = 'session_token'
export const SESSION_TTL_DAYS = 30
// A demo account, its data and its session are deleted this long after "Try the demo".
export const DEMO_TTL_HOURS = 24
export const EMAIL_VERIFICATION_TTL_HOURS = 24
export const PASSWORD_RESET_TTL_MINUTES = 30

export const EMAIL_NOT_VERIFIED_CODE = 'EMAIL_NOT_VERIFIED'
// For anything a demo account may not do with its login details. Today that
// is only reset-password; a future "change email/password" route reuses it.
export const DEMO_FORBIDDEN_MESSAGE = "Demo accounts can't change this. Create a free account to keep your work."
export const EMAIL_NOT_VERIFIED_MESSAGE = 'Please verify your email before accessing your workspace.'
