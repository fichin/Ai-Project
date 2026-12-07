// When the signed-in user changes, nothing of the previous user may stay on
// screen or in the query cache. What we saw live: a new demo started while
// the old session was still being restored, and the dashboard kept the old
// demo's numbers until a reload.
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { AuthProvider } from './AuthProvider'
import { useAuth } from './useAuth'
import {
  fetchCurrentUser,
  loginRequest,
  logoutRequest,
  startDemoRequest,
  updateProfileRequest,
} from '../components/auth/authApi'

vi.mock('../components/auth/authApi')

const OLD_DEMO = { id: 1, name: "Yesterday's demo", isDemo: true }
const NEW_DEMO = { id: 2, name: "Today's demo", isDemo: true }

function deferred() {
  let resolve
  const promise = new Promise((r) => (resolve = r))
  return { promise, resolve }
}

// TanStack Query tells components about new data on the next tick, so a
// check made right after a promise settles can pass before the screen updates.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }) => (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  )
  return { queryClient, wrapper }
}

const SIGN_INS = [
  ['Try the demo', (auth) => auth.startDemo(), () => startDemoRequest],
  ['logging in', (auth) => auth.login('b@example.com', 'pw'), () => loginRequest],
]

describe('AuthProvider — the query cache follows the signed-in user', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    fetchCurrentUser.mockResolvedValue({ user: OLD_DEMO })
    logoutRequest.mockResolvedValue(null)
  })

  it('logout leaves nothing of the user in the cache', async () => {
    const { queryClient, wrapper } = setup()
    const { result } = renderHook(() => useAuth(), { wrapper })
    await waitFor(() => expect(result.current.user).toEqual(OLD_DEMO))
    queryClient.setQueryData(['dashboard', 'summary'], { conversations: 3 })
    queryClient.setQueryData(['applications'], [{ id: 5, company: 'Acme' }])

    await act(() => result.current.logout())

    expect(result.current.user).toBeNull()
    expect(queryClient.getQueryCache().getAll()).toEqual([])
  })

  it('a profile update (same user) keeps the cache', async () => {
    updateProfileRequest.mockResolvedValue({ user: { ...OLD_DEMO, name: 'Renamed' } })
    const { queryClient, wrapper } = setup()
    const { result } = renderHook(() => useAuth(), { wrapper })
    await waitFor(() => expect(result.current.user).toEqual(OLD_DEMO))
    queryClient.setQueryData(['dashboard', 'summary'], { conversations: 3 })

    await act(() => result.current.updateProfile({ name: 'Renamed' }))

    expect(queryClient.getQueryData(['dashboard', 'summary'])).toEqual({ conversations: 3 })
  })

  // The live bug: the page's request left with the old cookie, the new
  // account arrived, then the old answer came back. It must not be shown.
  it.each(SIGN_INS)(
    "after %s, a page shows the new user's data, never the old user's late answer",
    async (_, signIn, request) => {
      let cookie = 'old'
      const answers = { old: deferred(), new: deferred() }
      const fetchSummary = vi.fn(() => answers[cookie].promise)
      request().mockImplementation(async () => {
        cookie = 'new'
        return { user: NEW_DEMO }
      })

      function DashboardNumbers() {
        const { data } = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: fetchSummary })
        return <p>{data ? `${data.conversations} conversations` : 'Loading'}</p>
      }
      // Like ProtectedRoute: the dashboard only mounts once someone is signed in.
      let auth
      function Page() {
        auth = useAuth()
        return auth.user ? <DashboardNumbers /> : null
      }
      const { wrapper: Wrapper } = setup()
      render(
        <Wrapper>
          <Page />
        </Wrapper>,
      )
      expect(await screen.findByText('Loading')).toBeInTheDocument()
      // The page's request starts in an effect after the render: wait for it.
      await waitFor(() => expect(fetchSummary).toHaveBeenCalledTimes(1)) // left with the old cookie

      await act(() => signIn(auth))
      await act(async () => answers.old.resolve({ conversations: 3 }))
      await settle()
      expect(screen.queryByText('3 conversations')).toBeNull()

      await act(async () => answers.new.resolve({ conversations: 2 }))
      expect(await screen.findByText('2 conversations')).toBeInTheDocument()
      expect(screen.queryByText('3 conversations')).toBeNull()
    },
  )
})

describe('AuthProvider — a slow session restore never overrides a newer sign-in', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it.each(SIGN_INS)('%s while the old session is still being restored keeps the new user', async (_, signIn, request) => {
    const restore = deferred()
    fetchCurrentUser.mockReturnValue(restore.promise)
    request().mockResolvedValue({ user: NEW_DEMO })
    const { wrapper } = setup()
    const { result } = renderHook(() => useAuth(), { wrapper })
    expect(result.current.isLoading).toBe(true)

    await act(() => signIn(result.current))
    expect(result.current.user).toEqual(NEW_DEMO)

    await act(async () => restore.resolve({ user: OLD_DEMO }))
    await settle()
    expect(result.current.user).toEqual(NEW_DEMO)
    expect(result.current.isLoading).toBe(false)
  })

  it('logging out while the session is still being restored stays signed out', async () => {
    const restore = deferred()
    fetchCurrentUser.mockReturnValue(restore.promise)
    logoutRequest.mockResolvedValue(null)
    const { wrapper } = setup()
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(() => result.current.logout())
    await act(async () => restore.resolve({ user: OLD_DEMO }))
    await settle()

    expect(result.current.user).toBeNull()
    expect(result.current.isLoading).toBe(false)
  })
})
