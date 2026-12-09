import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import Dashboard from './Dashboard'
import { fetchDashboardSummary } from '../components/dashboard/dashboardApi'
import { useAuth } from '../context/useAuth'

vi.mock('../components/dashboard/dashboardApi')
vi.mock('../context/useAuth')

const summary = {
  stats: {
    conversations: { total: 11, trendPct: 5, last7Days: 3 },
    projects: { active: 2, total: 4 },
    helperRuns: { total: 7, usedToday: 2, dailyCap: 10 },
    messages: { total: 44, trendPct: -2, last7Days: 10 },
  },
  usage: [],
  recentProjects: [],
  recentHelperRuns: [],
  recentActivity: [],
}

// Mimics real fetch: resolves/rejects like a plain promise, but also rejects
// with an AbortError the instant its signal is aborted — exactly what
// TanStack Query does when it cancels an in-flight queryFn (e.g. on
// unmount).
function deferredRequest() {
  let resolve
  const inner = new Promise((res) => {
    resolve = res
  })
  const wrapped = (options) =>
    new Promise((res, rej) => {
      options?.signal?.addEventListener('abort', () => {
        const error = new Error('The operation was aborted.')
        error.name = 'AbortError'
        rej(error)
      })
      inner.then(res)
    })
  return { resolve, wrapped }
}

function renderDashboard() {
  // A fresh QueryClient per test avoids cache bleed between tests — each
  // test gets its own isolated ['dashboard', 'summary'] cache entry.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Dashboard — summary query', () => {
  beforeEach(() => {
    fetchDashboardSummary.mockReset()
    useAuth.mockReturnValue({ user: { name: 'Ada Lovelace' } })
  })

  it('shows loading skeletons, then renders the fetched summary', async () => {
    const request = deferredRequest()
    fetchDashboardSummary.mockImplementation((options) => request.wrapped(options))

    renderDashboard()

    expect(screen.getByText('Welcome back, Ada 👋')).toBeInTheDocument()
    // StatCard hides its "secondary" line entirely while loading.
    expect(screen.queryByText('3 in the last 7 days')).not.toBeInTheDocument()

    request.resolve(summary)

    await waitFor(() => expect(screen.getByText('11')).toBeInTheDocument())
    expect(screen.getByText('3 in the last 7 days')).toBeInTheDocument()
    expect(screen.getByText('44')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
  })

  it('counts AI helper runs and lists the recent ones, each linking to its application', async () => {
    fetchDashboardSummary.mockResolvedValue({
      ...summary,
      recentHelperRuns: [
        { id: 3, helper: 'interview_coach', status: 'succeeded', applicationId: 12, company: 'Globex', title: 'React Developer', relativeTime: '5m ago' },
        { id: 2, helper: 'cv_tailor', status: 'failed', applicationId: 11, company: 'Acme', title: 'Frontend Developer', relativeTime: '1h ago' },
      ],
    })
    renderDashboard()

    // The label shows while loading too: wait for the numbers.
    expect(await screen.findByText('2 of 10 used today')).toBeInTheDocument()
    expect(screen.getByText('AI helper runs')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.queryByText('Agents')).not.toBeInTheDocument()

    const recent = screen.getByRole('region', { name: 'Recent AI helper runs' })
    expect(within(recent).getByRole('link', { name: /Interview prep.*Globex/ })).toHaveAttribute('href', '/pipeline/12')
    expect(within(recent).getByRole('link', { name: /Tailored CV bullets.*Acme/ })).toHaveAttribute('href', '/pipeline/11')
    expect(within(recent).getByText("Didn't finish")).toBeInTheDocument()
    expect(within(recent).getByRole('link', { name: 'All AI helpers' })).toHaveAttribute('href', '/agents')
  })

  // While a deploy is in progress the new page can briefly talk to the old
  // API, which has stats.agents instead: the page must still render.
  it('an older API without helper runs still renders the dashboard', async () => {
    const oldStats = { ...summary.stats, agents: { total: 3, active: 1 } }
    delete oldStats.helperRuns
    fetchDashboardSummary.mockResolvedValue({ ...summary, stats: oldStats, recentHelperRuns: undefined })
    renderDashboard()
    expect(await screen.findByText('0 of 0 used today')).toBeInTheDocument()
    expect(screen.getByText('No AI helper runs yet.')).toBeInTheDocument()
  })

  it('without helper runs, points to the applications', async () => {
    fetchDashboardSummary.mockResolvedValue(summary)
    renderDashboard()
    const recent = await screen.findByRole('region', { name: 'Recent AI helper runs' })
    expect(await within(recent).findByText(/No AI helper runs yet/)).toBeInTheDocument()
    expect(within(recent).getByRole('link', { name: 'Open an application' })).toHaveAttribute('href', '/pipeline')
  })

  it('passes an AbortSignal that is aborted when the component unmounts', async () => {
    const request = deferredRequest()
    fetchDashboardSummary.mockImplementation((options) => request.wrapped(options))

    const { unmount } = renderDashboard()

    expect(fetchDashboardSummary).toHaveBeenCalledWith(expect.objectContaining({ signal: expect.any(AbortSignal) }))
    const { signal } = fetchDashboardSummary.mock.calls[0][0]
    expect(signal.aborted).toBe(false)

    unmount()

    expect(signal.aborted).toBe(true)
  })

  it('shows an error with a Retry button on failure, without retrying automatically', async () => {
    fetchDashboardSummary.mockRejectedValueOnce(new Error('Network down'))

    renderDashboard()

    await waitFor(() => expect(screen.getByText('Network down')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(fetchDashboardSummary).toHaveBeenCalledTimes(1)
    // The stats grid isn't rendered at all while the error view is shown —
    // same as the original hand-rolled `error ? ... : ...` branch.
    expect(screen.queryByText('AI Conversations')).not.toBeInTheDocument()
  })

  it('re-fetches and renders the summary when Retry is clicked after a failure', async () => {
    fetchDashboardSummary.mockRejectedValueOnce(new Error('Network down'))
    renderDashboard()
    await waitFor(() => expect(screen.getByText('Network down')).toBeInTheDocument())

    const request = deferredRequest()
    fetchDashboardSummary.mockImplementation((options) => request.wrapped(options))
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    // The error view is replaced by the stats grid (now loading) for the
    // duration of the retry, rather than staying on screen until it
    // settles — matching the original loader's synchronous `setError(null)`.
    await waitFor(() => expect(screen.queryByText('Network down')).not.toBeInTheDocument())
    expect(screen.getByText('AI Conversations')).toBeInTheDocument()

    request.resolve(summary)

    await waitFor(() => expect(screen.getByText('11')).toBeInTheDocument())
    expect(fetchDashboardSummary).toHaveBeenCalledTimes(2)
  })
})
