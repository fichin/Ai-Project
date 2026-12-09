import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  applyPreferencesToDocument,
  DEFAULT_PREFERENCES,
  forgetTheme,
  LANDING_PAGE_OPTIONS,
  rememberTheme,
  THEME_STORAGE_KEY,
} from './preferences'
import {
  DEFAULT_PREFERENCES as SERVER_DEFAULT_PREFERENCES,
  LANDING_PAGES as SERVER_LANDING_PAGES,
} from '../../server/src/config/preferences.js'

afterEach(() => {
  const root = document.documentElement
  root.removeAttribute('data-theme')
  root.removeAttribute('data-accent')
  root.removeAttribute('data-density')
  root.removeAttribute('data-reduced-motion')
})

describe('applyPreferencesToDocument', () => {
  it('sets data-theme on <html> when an explicit theme is chosen', () => {
    applyPreferencesToDocument({ ...DEFAULT_PREFERENCES, theme: 'dark' })

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })

  it('removes data-theme when theme is "system", so the CSS media query takes over', () => {
    document.documentElement.setAttribute('data-theme', 'dark')

    applyPreferencesToDocument({ ...DEFAULT_PREFERENCES, theme: 'system' })

    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('always sets data-accent and data-density', () => {
    applyPreferencesToDocument({ ...DEFAULT_PREFERENCES, accent: 'purple', density: 'compact' })

    expect(document.documentElement.getAttribute('data-accent')).toBe('purple')
    expect(document.documentElement.getAttribute('data-density')).toBe('compact')
  })

  it('sets data-reduced-motion to "true" when reducedMotion is enabled', () => {
    applyPreferencesToDocument({ ...DEFAULT_PREFERENCES, reducedMotion: true })

    expect(document.documentElement.getAttribute('data-reduced-motion')).toBe('true')
  })

  it('removes data-reduced-motion when reducedMotion is disabled', () => {
    document.documentElement.setAttribute('data-reduced-motion', 'true')

    applyPreferencesToDocument({ ...DEFAULT_PREFERENCES, reducedMotion: false })

    expect(document.documentElement.hasAttribute('data-reduced-motion')).toBe(false)
  })
})

describe('defaults', () => {
  it('starts in dark mode when nothing is saved', () => {
    expect(DEFAULT_PREFERENCES.theme).toBe('dark')
  })

  // Shown as "Applications", stored as '/pipeline' (the URL the server keeps).
  it('offers Applications as a landing page, still stored as /pipeline; Dashboard stays the default', () => {
    expect(LANDING_PAGE_OPTIONS.find((o) => o.id === '/pipeline')?.label).toBe('Applications')
    expect(LANDING_PAGE_OPTIONS.some((o) => o.label === 'Pipeline')).toBe(false)
    expect(DEFAULT_PREFERENCES.defaultLandingPage).toBe('/dashboard')
  })

  // Same rename for the agents page: still stored as '/agents', so a saved
  // start page keeps working.
  it('offers AI helpers as a landing page, still stored as /agents', () => {
    expect(LANDING_PAGE_OPTIONS.find((o) => o.id === '/agents')?.label).toBe('AI helpers')
    expect(LANDING_PAGE_OPTIONS.some((o) => o.label === 'Agents')).toBe(false)
  })

  // Settings sends the chosen id straight to PATCH /api/preferences; an id
  // the server doesn't list is refused with a 400 and never saved.
  it('offers exactly the landing pages the server accepts', () => {
    expect(LANDING_PAGE_OPTIONS.map((o) => o.id)).toEqual(SERVER_LANDING_PAGES)
  })

  it('matches the server defaults exactly', () => {
    expect(DEFAULT_PREFERENCES).toEqual(SERVER_DEFAULT_PREFERENCES)
  })
})

describe('rememberTheme / forgetTheme', () => {
  afterEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('saves and removes the theme under the shared key', () => {
    rememberTheme('light')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
    forgetTheme()
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
  })

  it('never throws when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    expect(() => rememberTheme('light')).not.toThrow()
    expect(() => forgetTheme()).not.toThrow()
  })
})
