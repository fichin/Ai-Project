import { describe, expect, it, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { AuthProvider } from './AuthProvider'
import { PreferencesProvider } from './PreferencesProvider'
import { useAuth } from './useAuth'
import { usePreferences } from './usePreferences'
import { DEFAULT_PREFERENCES, THEME_STORAGE_KEY } from '../lib/preferences'
import { fetchCurrentUser, updateProfileRequest } from '../components/auth/authApi'
import { fetchPreferences, updatePreferencesRequest } from '../components/preferences/preferencesApi'

vi.mock('../components/auth/authApi')
vi.mock('../components/preferences/preferencesApi')

function Wrapper({ children }) {
  return (
    <AuthProvider>
      <PreferencesProvider>{children}</PreferencesProvider>
    </AuthProvider>
  )
}

describe('PreferencesProvider — memoized context value', () => {
  beforeEach(() => {
    localStorage.clear()
    fetchCurrentUser.mockResolvedValue({ user: { id: 1, name: 'Ada' } })
    fetchPreferences.mockResolvedValue({ ...DEFAULT_PREFERENCES })
  })

  it('keeps the same context value reference across an unrelated auth change (profile update)', async () => {
    updateProfileRequest.mockResolvedValue({ user: { id: 1, name: 'Ada Lovelace' } })

    const { result } = renderHook(() => ({ auth: useAuth(), prefs: usePreferences() }), {
      wrapper: Wrapper,
    })

    await waitFor(() => expect(result.current.auth.isLoading).toBe(false))
    await waitFor(() => expect(result.current.prefs.isLoading).toBe(false))
    const prefsBefore = result.current.prefs

    await act(async () => {
      await result.current.auth.updateProfile({ name: 'Ada Lovelace' })
    })

    // The user's name changed (a real, necessary auth re-render)...
    expect(result.current.auth.user.name).toBe('Ada Lovelace')
    // ...but preferences data never changed, so consumers of usePreferences()
    // should not see a new object reference and re-render for no reason.
    expect(result.current.prefs).toBe(prefsBefore)
  })

  it('produces a new value when preferences actually change', async () => {
    updatePreferencesRequest.mockResolvedValue({ ...DEFAULT_PREFERENCES, theme: 'light' })

    const { result } = renderHook(() => usePreferences(), { wrapper: Wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    const before = result.current

    await act(async () => {
      await result.current.updatePreferences({ theme: 'light' })
    })

    expect(result.current).not.toBe(before)
    expect(result.current.preferences.theme).toBe('light')
  })

  it('rolls back to the correct prior preferences (not a stale closure) when a later update fails', async () => {
    updatePreferencesRequest
      .mockResolvedValueOnce({ ...DEFAULT_PREFERENCES, theme: 'light' })
      .mockRejectedValueOnce(new Error('save failed'))

    const { result } = renderHook(() => usePreferences(), { wrapper: Wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))

    await act(async () => {
      await result.current.updatePreferences({ theme: 'light' })
    })
    expect(result.current.preferences.theme).toBe('light')

    await act(async () => {
      await result.current.updatePreferences({ accent: 'purple' }).catch(() => {})
    })

    // The rollback must restore the state from just before this call
    // (theme: 'light'), not a stale closure captured on the provider's very
    // first render (theme: the original default) — this is what
    // `updatePreferences` reading `preferencesRef.current` (instead of
    // closing over `preferences` directly) guarantees.
    expect(result.current.preferences.theme).toBe('light')
  })
})

describe('PreferencesProvider — the theme on <html> and the device key', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  it("signed out: dark, and the last user's theme is forgotten", async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    document.documentElement.setAttribute('data-theme', 'light')
    fetchCurrentUser.mockResolvedValue({ user: null })

    const { result } = renderHook(() => usePreferences(), { wrapper: Wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
  })

  it('a new user with no saved choice gets dark', async () => {
    fetchCurrentUser.mockResolvedValue({ user: { id: 1, name: 'Ada' } })
    fetchPreferences.mockResolvedValue({ ...DEFAULT_PREFERENCES })

    const { result } = renderHook(() => usePreferences(), { wrapper: Wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
  })

  it('a user who picked light keeps light, and the next load starts light', async () => {
    fetchCurrentUser.mockResolvedValue({ user: { id: 1, name: 'Ada' } })
    fetchPreferences.mockResolvedValue({ ...DEFAULT_PREFERENCES, theme: 'light' })

    const { result } = renderHook(() => usePreferences(), { wrapper: Wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
  })

  it('switching theme in Settings updates the key too', async () => {
    fetchCurrentUser.mockResolvedValue({ user: { id: 1, name: 'Ada' } })
    fetchPreferences.mockResolvedValue({ ...DEFAULT_PREFERENCES })
    updatePreferencesRequest.mockResolvedValue({ ...DEFAULT_PREFERENCES, theme: 'system' })

    const { result } = renderHook(() => usePreferences(), { wrapper: Wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => {
      await result.current.updatePreferences({ theme: 'system' })
    })

    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('system')
  })

  // The optimistic update saves the new theme right away; if the server then
  // refuses it, the key must roll back with the page, or the next load
  // starts in a theme that was never saved.
  it('a failed theme change rolls the key back too', async () => {
    fetchCurrentUser.mockResolvedValue({ user: { id: 1, name: 'Ada' } })
    fetchPreferences.mockResolvedValue({ ...DEFAULT_PREFERENCES })
    updatePreferencesRequest.mockRejectedValue(new Error('save failed'))

    const { result } = renderHook(() => usePreferences(), { wrapper: Wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => {
      await result.current.updatePreferences({ theme: 'light' }).catch(() => {})
    })

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
  })
})
