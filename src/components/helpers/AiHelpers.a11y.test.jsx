// axe-core on the AI helpers' states a user can reach.
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AiHelpers from './AiHelpers'
import { ToastProvider } from '../toast/ToastProvider'
import { fetchHelperRuns, startHelperRunRequest } from './helpersApi'
import { fetchDocuments } from '../cv/cvApi'
import { axeViolations } from '../../test/axe'

vi.mock('./helpersApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchHelperRuns: vi.fn(),
  startHelperRunRequest: vi.fn(),
}))
vi.mock('../cv/cvApi', async (importOriginal) => ({ ...(await importOriginal()), fetchDocuments: vi.fn() }))

const APPLICATION = { id: 5, jobPosting: { id: 50, company: 'Acme', rawText: 'We need React.' } }

const BULLETS = {
  id: 21,
  helper: 'cv_tailor',
  documentId: 1,
  documentFileName: 'ada-cv.pdf',
  status: 'succeeded',
  output: { bullets: [{ skill: 'React', text: 'Built a React app.', evidence: ['Skills: React'] }] },
  error: null,
  model: 'sample',
  createdAt: '2026-12-08T10:00:00.000Z',
  isOutdated: true,
}
const LETTER = {
  ...BULLETS,
  id: 22,
  helper: 'cover_letter',
  isOutdated: false,
  output: { paragraphs: [{ text: 'I am applying.', evidence: ['Skills: React'] }, { text: 'I like React.', evidence: ['Skills: React'] }] },
}

const PREP = {
  ...BULLETS,
  id: 24,
  helper: 'interview_coach',
  isOutdated: false,
  output: {
    questions: [
      { question: 'Why React?', jobAdQuotes: ['We need React.'], answerPoints: [{ text: 'I use React.', evidence: ['Skills: React'] }], gap: '' },
      { question: 'Have you used GraphQL?', jobAdQuotes: ['We need React.'], answerPoints: [], gap: 'Not in your CV yet.' },
    ],
  },
}

function renderHelpers({ documents = [{ id: 1, fileName: 'ada-cv.pdf' }], runs = [] } = {}) {
  fetchDocuments.mockResolvedValue(documents)
  fetchHelperRuns.mockResolvedValue(runs)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <MemoryRouter>
          <AiHelpers application={APPLICATION} />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
}

// axe analyses every element: slow work, not a wait (see Pipeline.a11y.test.jsx).
describe('AI helpers accessibility (axe, WCAG A and AA)', { timeout: 15_000 }, () => {
  beforeEach(() => {
    startHelperRunRequest.mockReset()
  })

  it('before any draft', async () => {
    renderHelpers()
    await screen.findByText('No CV bullets yet.')
    expect(await axeViolations()).toEqual([])
  })

  it('with all three results, one out of date', async () => {
    renderHelpers({ runs: [PREP, LETTER, BULLETS] })
    await screen.findByRole('article', { name: 'Interview prep' })
    expect(await axeViolations()).toEqual([])
  })

  it('while a helper runs, and after it failed', async () => {
    let finish
    startHelperRunRequest.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    renderHelpers()
    fireEvent.click(await screen.findByRole('button', { name: 'Draft a cover letter' }))
    await screen.findByText(/Drafting a cover letter/)
    expect(await axeViolations()).toEqual([])

    finish({ ...LETTER, id: 23, status: 'failed', output: null, error: 'AI is busy, try again in a minute.' })
    await screen.findByRole('alert')
    expect(await axeViolations()).toEqual([])
  })

  it('without a CV', async () => {
    renderHelpers({ documents: [] })
    await screen.findByRole('link', { name: 'Add a CV on My CV' })
    expect(await axeViolations()).toEqual([])
  })
})
