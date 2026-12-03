import { describe, expect, it } from 'vitest'
import { formatTimeLeft, formatRetryAfter } from './formatDuration'

const MIN = 60 * 1000
const HOUR = 60 * MIN

describe('formatTimeLeft', () => {
  it('shows hours and minutes', () => {
    expect(formatTimeLeft(2 * HOUR + 5 * MIN)).toBe('2 h 5 min')
    expect(formatTimeLeft(23 * HOUR + 59 * MIN)).toBe('23 h 59 min')
  })

  it('shows only minutes in the last hour', () => {
    expect(formatTimeLeft(45 * MIN)).toBe('45 min')
  })

  // A countdown rounds up, once, on the total: the minutes must carry into
  // the hours, and the last seconds must never read as "0 min".
  it('rounds up times that are not whole minutes, carrying into the hours', () => {
    expect(formatTimeLeft(2 * HOUR + 59 * MIN + 40 * 1000)).toBe('3 h')
    expect(formatTimeLeft(59 * MIN + 1000)).toBe('1 h')
    expect(formatTimeLeft(2 * HOUR + 4 * MIN + 1000)).toBe('2 h 5 min')
  })

  it('shows "1 min" in the last minute, not "0 min"', () => {
    expect(formatTimeLeft(20 * 1000)).toBe('1 min')
    expect(formatTimeLeft(1)).toBe('1 min')
  })

  it('returns null once the time is up', () => {
    expect(formatTimeLeft(0)).toBeNull()
    expect(formatTimeLeft(-5 * MIN)).toBeNull()
    expect(formatTimeLeft(NaN)).toBeNull()
  })
})

describe('formatRetryAfter', () => {
  it('uses minutes under an hour, rounded up', () => {
    expect(formatRetryAfter(2400)).toBe('in about 40 minutes')
    expect(formatRetryAfter(61)).toBe('in about 2 minutes')
    expect(formatRetryAfter(30)).toBe('in about 1 minute')
  })

  it('uses hours from an hour on, rounded up', () => {
    expect(formatRetryAfter(3600)).toBe('in about 1 hour')
    expect(formatRetryAfter(3601)).toBe('in about 2 hours')
    expect(formatRetryAfter(23 * 3600 + 10)).toBe('in about 24 hours')
  })

  it('says "later" without a usable value', () => {
    expect(formatRetryAfter(undefined)).toBe('later')
    expect(formatRetryAfter(0)).toBe('later')
  })
})
