const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// The demo banner's countdown: "2 h 5 min", or "45 min" in the last hour.
// null once the time is up, so the caller can say the account has expired.
export function formatTimeLeft(ms) {
  if (!(ms > 0)) return null
  const hours = Math.floor(ms / HOUR)
  const minutes = Math.round((ms % HOUR) / MINUTE)
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`
}

// For a Retry-After in seconds: "in about 40 minutes", "in about 3 hours".
// Rounded up, so we never tell someone to come back too early.
export function formatRetryAfter(seconds) {
  if (!(seconds > 0)) return 'later'
  if (seconds < 60 * 60) return `in about ${plural(Math.ceil(seconds / 60), 'minute')}`
  return `in about ${plural(Math.ceil(seconds / 3600), 'hour')}`
}
