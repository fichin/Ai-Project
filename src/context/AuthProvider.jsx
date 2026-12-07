import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AuthContext } from './AuthContext'
import {
  fetchCurrentUser,
  loginRequest,
  registerRequest,
  logoutRequest,
  updateProfileRequest,
  startDemoRequest,
} from '../components/auth/authApi'

// A 401 here specifically can be a transient race rather than a genuinely
// missing/expired session — same reasoning as queryClient.js's
// isUnauthorized, but this call sits outside TanStack Query (it runs once
// on mount, before there's a user to key any query on), so it needs its
// own one-retry safety net. A short delay first gives whatever caused the
// race (e.g. several concurrent credentialed cross-site fetches firing on
// first load) a moment to clear, matching queryClient's own first-retry
// backoff. Any other error (including a second 401) is not retried.
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchCurrentUserWithRetry() {
  try {
    return await fetchCurrentUser()
  } catch (error) {
    if (error?.status !== 401) throw error
    await wait(1000)
    return fetchCurrentUser()
  }
}

export function AuthProvider({ children }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const userIdRef = useRef(null)
  // Counts the sign-ins and sign-outs started here. A session restore that
  // began before one of them answers about an older session: ignored.
  const authChangesRef = useRef(0)

  // The one way `user` changes. When it becomes a different person (or
  // nobody), the query cache is wiped first: its keys are not per user, so
  // anything left would be shown to the next person in this tab.
  // - Signed out: clear() drops every query; the protected pages are
  //   leaving the screen anyway.
  // - Someone else: resetQueries() drops every query's data too, but also
  //   cancels requests still on their way (sent with the old cookie) and
  //   refetches what is on screen as the new user. clear() alone would leave
  //   such a page loading forever, or showing the old user's late answer.
  const changeUser = useCallback(
    (next) => {
      const nextId = next?.id ?? null
      if (nextId !== userIdRef.current) {
        userIdRef.current = nextId
        if (next) queryClient.resetQueries()
        else queryClient.clear()
      }
      setUser(next)
    },
    [queryClient],
  )

  async function restoreSession() {
    const changesAtStart = authChangesRef.current
    const isStale = () => authChangesRef.current !== changesAtStart
    try {
      const data = await fetchCurrentUserWithRetry()
      if (!isStale()) changeUser(data.user)
    } catch {
      if (!isStale()) changeUser(null)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    // Restoring the logged-in user from the session cookie on mount, same
    // pattern as the other pages' initial-data-fetch effects.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    restoreSession()
    // Once, on mount: restoreSession only calls stable setters (changeUser).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Stable across renders (none of these read `user`/`isLoading` from the
  // closure, only call changeUser, itself stable), so memoizing the context
  // value below actually holds — PreferencesProvider and every other
  // useAuth() consumer only re-render when `user`/`isLoading` genuinely
  // change, not on every AuthProvider render.
  const login = useCallback(
    async (email, password) => {
      authChangesRef.current += 1
      const data = await loginRequest(email, password)
      changeUser(data.user)
    },
    [changeUser],
  )

  // "Try the demo": the server creates the account and sets the session
  // cookie, so from here on it is the same as a login.
  const startDemo = useCallback(async () => {
    authChangesRef.current += 1
    const data = await startDemoRequest()
    changeUser(data.user)
  }, [changeUser])

  const register = useCallback(async (email, password, name) => {
    // No session is created here — the account needs email verification
    // before it can be used, so there's no `user` to store yet.
    return registerRequest(email, password, name)
  }, [])

  // Always signs out here, even if the server call fails (offline, 500):
  // callers navigate right after `await logout()`, so a rejection would
  // leave them stuck on the page. The trade-off: if the request really
  // failed, the session cookie may still be valid, and a reload could sign
  // the user back in. Signing out locally is still the honest result.
  const logout = useCallback(async () => {
    authChangesRef.current += 1
    try {
      await logoutRequest()
    } catch {
      // Nothing to show: the user asked to leave, and locally they have.
    } finally {
      changeUser(null)
    }
  }, [changeUser])

  // Single place that writes profile changes back into the shared session
  // user — the Navbar, sidebar, and Settings page all read from the same
  // `user` value, so this is the only update any of them need to trigger.
  const updateProfile = useCallback(async (fields) => {
    const data = await updateProfileRequest(fields)
    changeUser(data.user)
    return data.user
  }, [changeUser])

  const value = useMemo(
    () => ({ user, isLoading, login, startDemo, register, logout, updateProfile }),
    [user, isLoading, login, startDemo, register, logout, updateProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
