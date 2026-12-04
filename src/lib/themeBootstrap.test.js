// Runs the real inline script from index.html (the one that sets the theme
// before React loads), so these tests break if that script changes.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { THEME_STORAGE_KEY } from './preferences'
// The file exactly as Vite serves it.
import html from '../../index.html?raw'

// The only <script> without a src attribute.
const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)[1]

function runBootstrap() {
  new Function(inlineScript)()
  return document.documentElement.getAttribute('data-theme')
}

afterEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  vi.restoreAllMocks()
})

describe('the theme bootstrap script in index.html', () => {
  it('sits in <head>, before the app bundle, so it runs before the first paint', () => {
    expect(html.indexOf(inlineScript)).toBeLessThan(html.indexOf('</head>'))
    expect(html.indexOf(inlineScript)).toBeLessThan(html.indexOf('src="/src/main.jsx"'))
  })

  it('reads the same key the app writes', () => {
    expect(inlineScript).toContain(`'${THEME_STORAGE_KEY}'`)
  })

  it('starts dark when nothing is saved (new visitor, signed out)', () => {
    expect(runBootstrap()).toBe('dark')
  })

  it('keeps light for a user who picked light', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    expect(runBootstrap()).toBe('light')
  })

  it('keeps dark for a user who picked dark', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    expect(runBootstrap()).toBe('dark')
  })

  it('leaves data-theme unset for "system", so the CSS media query decides', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'system')
    expect(runBootstrap()).toBeNull()
  })

  it('falls back to dark for an unknown value', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'neon')
    expect(runBootstrap()).toBe('dark')
  })

  it('falls back to dark when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    expect(runBootstrap()).toBe('dark')
  })
})
