// Mirrors server/src/config/preferences.js — option ids must match exactly
// since they're sent straight through to PATCH /api/preferences.
export const THEME_OPTIONS = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'system', label: 'System' },
]

export const ACCENT_OPTIONS = [
  { id: 'blue', label: 'Blue' },
  { id: 'purple', label: 'Purple' },
  { id: 'cyan', label: 'Cyan' },
]

export const DENSITY_OPTIONS = [
  { id: 'comfortable', label: 'Comfortable' },
  { id: 'compact', label: 'Compact' },
]

export const LANDING_PAGE_OPTIONS = [
  { id: '/dashboard', label: 'Dashboard' },
  // The id is the URL the server stores, so it stays /pipeline; only the name changed.
  { id: '/pipeline', label: 'Applications' },
  { id: '/assistant', label: 'AI Assistant' },
  // Same for /agents: the page is called "AI helpers" now.
  { id: '/agents', label: 'AI helpers' },
  { id: '/projects', label: 'Projects' },
  { id: '/settings', label: 'Settings' },
]

// Dark is the default for anyone without a saved choice (new accounts, demo
// visitors, the login page). Must match server/src/config/preferences.js.
export const DEFAULT_PREFERENCES = {
  theme: 'dark',
  accent: 'blue',
  density: 'comfortable',
  sidebarCollapsed: false,
  defaultLandingPage: '/dashboard',
  reducedMotion: false,
}

// The last signed-in user's theme on this device, read by the inline script
// in index.html before the first paint (no user id: it runs before login is
// known). Keep the key in sync with that script.
export const THEME_STORAGE_KEY = 'ai-project:theme'

export function rememberTheme(theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Storage blocked: the next load just starts dark until preferences load.
  }
}

export function forgetTheme() {
  try {
    localStorage.removeItem(THEME_STORAGE_KEY)
  } catch {
    // Same as above.
  }
}

// Reflects the current preferences onto <html> as data-attributes so the
// CSS in index.css (theme/accent/density/motion blocks) can react — see
// PreferencesProvider, the single place that calls this.
export function applyPreferencesToDocument(preferences) {
  const root = document.documentElement

  if (preferences.theme === 'system') {
    root.removeAttribute('data-theme')
  } else {
    root.setAttribute('data-theme', preferences.theme)
  }

  root.setAttribute('data-accent', preferences.accent)
  root.setAttribute('data-density', preferences.density)

  if (preferences.reducedMotion) {
    root.setAttribute('data-reduced-motion', 'true')
  } else {
    root.removeAttribute('data-reduced-motion')
  }
}
