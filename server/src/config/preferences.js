export const THEMES = ['dark', 'light', 'system']
export const ACCENTS = ['blue', 'purple', 'cyan']
export const DENSITIES = ['comfortable', 'compact']

// Mirrors AppSidebar's NAV_ITEMS — the only routes it makes sense to land on
// after login. Must match LANDING_PAGE_OPTIONS in src/lib/preferences.js
// (a frontend test checks it).
export const LANDING_PAGES = ['/dashboard', '/pipeline', '/assistant', '/agents', '/projects', '/settings']

// Returned for a user with no user_preferences row (every new account and demo
// visitor). The column's DEFAULT 'system' in 0001 is never used: the upsert
// always writes theme. Must match src/lib/preferences.js.
export const DEFAULT_PREFERENCES = {
  theme: 'dark',
  accent: 'blue',
  density: 'comfortable',
  sidebarCollapsed: false,
  defaultLandingPage: '/dashboard',
  reducedMotion: false,
}
