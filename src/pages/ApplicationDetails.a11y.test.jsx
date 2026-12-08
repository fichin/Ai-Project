// axe-core on the states of the application page a user can reach.
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ApplicationDetails from './ApplicationDetails'
import { ToastProvider } from '../components/toast/ToastProvider'
import { fetchApplication } from '../components/pipeline/applicationsApi'
import { fetchAnalyses, startAnalysisRequest } from '../components/analysis/analysisApi'
import { fetchDocuments } from '../components/cv/cvApi'
import { axeViolations } from '../test/axe'

vi.mock('../components/pipeline/applicationsApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchApplication: vi.fn(),
}))
vi.mock('../components/analysis/analysisApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchAnalyses: vi.fn(),
  startAnalysisRequest: vi.fn(),
}))
vi.mock('../components/cv/cvApi', async (importOriginal) => ({ ...(await importOriginal()), fetchDocuments: vi.fn() }))
// The page also shows the AI helpers (PR 13a): no saved drafts here.
vi.mock('../components/helpers/helpersApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchHelperRuns: vi.fn().mockResolvedValue([]),
  startHelperRunRequest: vi.fn(),
}))

const APPLICATION = {
  id: 5,
  status: 'saved',
  jobPosting: { id: 50, company: 'Acme', title: 'Frontend Developer', url: null, rawText: 'We need React and GraphQL.' },
  events: [],
}

const SUCCEEDED = {
  id: 11,
  documentId: 1,
  documentFileName: 'ada-cv.pdf',
  status: 'succeeded',
  report: {
    required_skills: ['React', 'GraphQL'],
    matched: [{ skill: 'React', evidence: 'Skills: React' }],
    missing: ['GraphQL'],
    score: 50,
    reasons: ['React is shown, GraphQL is not.'],
  },
  error: null,
  model: 'mock',
  inputTokens: 100,
  outputTokens: 50,
  latencyMs: 20,
  createdAt: '2026-12-06T10:00:00.000Z',
  isOutdated: true,
}

function renderPage({ documents = [{ id: 1, fileName: 'ada-cv.pdf' }], analyses = [] } = {}) {
  fetchApplication.mockResolvedValue(APPLICATION)
  fetchDocuments.mockResolvedValue(documents)
  fetchAnalyses.mockResolvedValue(analyses)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/pipeline/5']}>
          <Routes>
            <Route path="/pipeline/:id" element={<ApplicationDetails />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
}

// axe analyses every element: slow work, not a wait (see Pipeline.a11y.test.jsx).
describe('Application page accessibility (axe, WCAG A and AA)', { timeout: 15_000 }, () => {
  beforeEach(() => {
    startAnalysisRequest.mockReset()
  })

  it('before any check', async () => {
    renderPage()
    await screen.findByText('No report yet.')
    expect(await axeViolations()).toEqual([])
  })

  it('with an out-of-date report', async () => {
    renderPage({ analyses: [SUCCEEDED] })
    await screen.findByRole('article', { name: /Fit score: 50/ })
    expect(await axeViolations()).toEqual([])
  })

  it('while a check is running, and after it failed', async () => {
    let finish
    startAnalysisRequest.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Check my fit' }))
    await screen.findByText(/This can take up to 30 seconds/)
    expect(await axeViolations()).toEqual([])

    finish({ ...SUCCEEDED, id: 12, status: 'failed', report: null, error: 'AI is busy, try again in a minute.' })
    await screen.findByRole('alert')
    expect(await axeViolations()).toEqual([])
  })

  it('without a CV', async () => {
    renderPage({ documents: [] })
    await screen.findByRole('link', { name: 'Upload one on My CV' })
    expect(await axeViolations()).toEqual([])
  })
})
