// axe-core on the AI helpers page's states.
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AiHelpersPage from './AiHelpersPage'
import { fetchRecentHelperRuns } from '../components/helpers/helpersApi'
import { axeViolations } from '../test/axe'

vi.mock('../components/helpers/helpersApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchRecentHelperRuns: vi.fn(),
}))

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AiHelpersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

// axe analyses every element: slow work, not a wait (see Pipeline.a11y.test.jsx).
describe('AI helpers page accessibility (axe, WCAG A and AA)', { timeout: 15_000 }, () => {
  it('with recent runs', async () => {
    fetchRecentHelperRuns.mockResolvedValue({
      runs: [{ id: 3, helper: 'interview_coach', status: 'succeeded', applicationId: 12, company: 'Globex', title: 'React Developer', relativeTime: '5m ago' }],
      usedToday: 1,
      dailyCap: 10,
    })
    renderPage()
    await screen.findByRole('link', { name: /Interview prep/ })
    expect(await axeViolations()).toEqual([])
  })

  it('without runs', async () => {
    fetchRecentHelperRuns.mockResolvedValue({ runs: [], usedToday: 0, dailyCap: 10 })
    renderPage()
    await screen.findByText(/No AI helper runs yet/)
    expect(await axeViolations()).toEqual([])
  })
})
