import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AiHelpersPage from './AiHelpersPage'
import { fetchRecentHelperRuns } from '../components/helpers/helpersApi'

vi.mock('../components/helpers/helpersApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchRecentHelperRuns: vi.fn(),
}))

const RUNS = [
  { id: 3, helper: 'interview_coach', status: 'succeeded', applicationId: 12, company: 'Globex', title: 'React Developer', relativeTime: '5m ago' },
  { id: 2, helper: 'cv_tailor', status: 'failed', applicationId: 11, company: 'Acme', title: 'Frontend Developer', relativeTime: '1h ago' },
]

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AiHelpersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AI helpers page', () => {
  beforeEach(() => {
    fetchRecentHelperRuns.mockReset().mockResolvedValue({ runs: RUNS, usedToday: 2, dailyCap: 10 })
  })

  it('explains the three helpers and how they stay honest', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'AI helpers' })).toBeInTheDocument()
    const honesty = { 'CV tailor': /quotes the CV lines/, 'Cover letter writer': /quotes the CV lines/, 'Interview coach': /quotes the job ad/ }
    for (const [name, rule] of Object.entries(honesty)) {
      const card = screen.getByRole('heading', { level: 3, name }).closest('li')
      expect(within(card).getByText(rule)).toBeInTheDocument()
    }
    expect(screen.getByRole('link', { name: 'Open your applications' })).toHaveAttribute('href', '/pipeline')
    // Nothing left of the old agents page.
    expect(screen.queryByRole('button', { name: /agent/i })).not.toBeInTheDocument()
  })

  it("shows today's usage, shared by all three helpers", async () => {
    renderPage()
    expect(await screen.findByText("You've used 2 of your 10 AI helper runs today.")).toBeInTheDocument()
  })

  it('lists the recent runs, each linking to its application', async () => {
    renderPage()
    const recent = await screen.findByRole('region', { name: 'Your recent runs' })
    expect(await within(recent).findByRole('link', { name: /Interview prep.*React Developer at Globex/ })).toHaveAttribute('href', '/pipeline/12')
    expect(within(recent).getByRole('link', { name: /Tailored CV bullets.*Acme/ })).toHaveAttribute('href', '/pipeline/11')
    expect(within(recent).getByText("Didn't finish")).toBeInTheDocument()
    expect(within(recent).queryByRole('link', { name: 'All AI helpers' })).not.toBeInTheDocument()
  })

  it('without runs, points to the applications', async () => {
    fetchRecentHelperRuns.mockResolvedValue({ runs: [], usedToday: 0, dailyCap: 2 })
    renderPage()
    const recent = await screen.findByRole('region', { name: 'Your recent runs' })
    expect(await within(recent).findByText(/No AI helper runs yet/)).toBeInTheDocument()
    expect(screen.getByText("You've used 0 of your 2 AI helper runs today.")).toBeInTheDocument()
  })

  it('a failed load shows the error and Retry loads again', async () => {
    fetchRecentHelperRuns.mockRejectedValueOnce(new Error('Network down'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText("You've used 2 of your 10 AI helper runs today.")).toBeInTheDocument()
  })
})
