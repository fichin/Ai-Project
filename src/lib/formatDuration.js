const MINUTE = 60 * 1000

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// The demo banner's countdown: "2 h 5 min", "3 h", or "45 min" in the last
// hour. null once the time is up, so the caller can say the account expired.
// Rounded up once, on the total, before splitting: rounding the minutes on
// their own gave "2 h 60 min", and the last seconds read as "0 min".
export function formatTimeLeft(ms) {
  if (!(ms > 0)) return null
  const totalMinutes = Math.ceil(ms / MINUTE)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes} min`
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`
}

// For a Retry-After in seconds: "in about 40 minutes", "in about 3 hours".
// Rounded up, so we never tell someone to come back too early.
export function formatRetryAfter(seconds) {
  if (!(seconds > 0)) return 'later'
  if (seconds < 60 * 60) return `in about ${plural(Math.ceil(seconds / 60), 'minute')}`
  return `in about ${plural(Math.ceil(seconds / 3600), 'hour')}`
}
