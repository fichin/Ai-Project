import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ApplicationDetails from './ApplicationDetails'
import { ToastProvider } from '../components/toast/ToastProvider'
import { fetchApplication, updateJobPostingRequest } from '../components/pipeline/applicationsApi'
import { fetchAnalyses, startAnalysisRequest } from '../components/analysis/analysisApi'
import { fetchDocuments } from '../components/cv/cvApi'
import { fetchHelperRuns } from '../components/helpers/helpersApi'

vi.mock('../components/pipeline/applicationsApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchApplication: vi.fn(),
  updateJobPostingRequest: vi.fn(),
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

const JOB_AD = 'We need React, TypeScript and GraphQL.'

function application(fields = {}) {
  return {
    id: 5,
    status: 'applied',
    jobPosting: { id: 50, company: 'Acme', title: 'Frontend Developer', url: null, rawText: JOB_AD },
    events: [],
    ...fields,
  }
}

const CVS = [
  { id: 1, fileName: 'ada-cv.pdf', textLength: 900 },
  { id: 2, fileName: null, textLength: 400 },
]

function analysis(fields = {}) {
  return {
    id: 11,
    documentId: 1,
    documentFileName: 'ada-cv.pdf',
    status: 'succeeded',
    report: {
      required_skills: ['React', 'TypeScript', 'GraphQL'],
      matched: [
        { skill: 'React', evidence: 'Skills: React, TypeScript' },
        { skill: 'TypeScript', evidence: 'React, TypeScript, Vitest' },
      ],
      missing: ['GraphQL'],
      score: 68,
      reasons: ['React and TypeScript are shown.', 'GraphQL is not.'],
    },
    error: null,
    model: 'openai/gpt-oss-120b',
    promptVersion: 'fit-analysis.v1',
    inputTokens: 3000,
    outputTokens: 900,
    latencyMs: 4200,
    costUsd: 0,
    createdAt: '2026-12-06T10:00:00.000Z',
    isOutdated: false,
    ...fields,
  }
}

function renderPage() {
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
  return queryClient
}

const fitSection = async () => (await screen.findByRole('heading', { name: 'Fit with your CV' })).closest('section')

describe('Application page: job ad and fit check', () => {
  beforeEach(() => {
    fetchApplication.mockReset().mockResolvedValue(application())
    fetchDocuments.mockReset().mockResolvedValue(CVS)
    fetchAnalyses.mockReset().mockResolvedValue([])
    fetchHelperRuns.mockReset().mockResolvedValue([])
    startAnalysisRequest.mockReset()
    updateJobPostingRequest.mockReset()
  })

  it('shows the company, title, status and the job ad text', async () => {
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Acme' })).toBeInTheDocument()
    expect(screen.getByText('Frontend Developer · Applied')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /Paste the full job ad/ })).toHaveValue(JOB_AD)
    expect(screen.getByRole('link', { name: '← Back to pipeline' })).toHaveAttribute('href', '/pipeline')
    expect(fetchApplication).toHaveBeenCalledWith('5', expect.anything())
  })

  it('an unknown application says so', async () => {
    fetchApplication.mockRejectedValue(Object.assign(new Error('Application not found.'), { status: 404 }))
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Application not found' })).toBeInTheDocument()
  })

  it('saves the job ad text', async () => {
    updateJobPostingRequest.mockResolvedValue({ id: 50, rawText: 'New ad text' })
    renderPage()
    const box = await screen.findByRole('textbox', { name: /Paste the full job ad/ })
    fireEvent.change(box, { target: { value: 'New ad text' } })
    expect(screen.getByText(/unsaved changes/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save job ad' }))

    expect(await screen.findByText('Saved the job ad.')).toBeInTheDocument()
    expect(updateJobPostingRequest).toHaveBeenCalledWith(50, { rawText: 'New ad text' })
    expect(screen.queryByText(/unsaved changes/)).toBeNull()
  })

  // The server decides isOutdated: after a save the reports must be asked for again.
  it('after saving a new job ad, the report shows as out of date', async () => {
    fetchAnalyses.mockResolvedValueOnce([analysis()]).mockResolvedValue([analysis({ isOutdated: true })])
    updateJobPostingRequest.mockResolvedValue({ id: 50, rawText: 'We need Vue.' })
    renderPage()
    await screen.findByRole('article', { name: /Fit score: 68/ })
    expect(screen.queryByText(/This report is out of date/)).toBeNull()

    fireEvent.change(screen.getByRole('textbox', { name: /Paste the full job ad/ }), { target: { value: 'We need Vue.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save job ad' }))
    expect(await screen.findByText(/This report is out of date/)).toBeInTheDocument()
  })

  // Same for the AI helpers' drafts (PR 13a).
  it('after saving a new job ad, a helper draft shows as out of date', async () => {
    const draft = {
      id: 21,
      helper: 'cv_tailor',
      documentId: 1,
      documentFileName: 'ada-cv.pdf',
      status: 'succeeded',
      output: { bullets: [{ skill: 'React', text: 'Built a React app.', evidence: ['Skills: React, TypeScript'] }] },
      error: null,
      model: 'openai/gpt-oss-120b',
      createdAt: '2026-12-08T10:00:00.000Z',
      isOutdated: false,
    }
    fetchHelperRuns.mockResolvedValueOnce([draft]).mockResolvedValue([{ ...draft, isOutdated: true }])
    updateJobPostingRequest.mockResolvedValue({ id: 50, rawText: 'We need Vue.' })
    renderPage()
    await screen.findByRole('article', { name: 'Tailored CV bullets' })
    expect(screen.queryByText(/This draft is out of date/)).toBeNull()

    fireEvent.change(screen.getByRole('textbox', { name: /Paste the full job ad/ }), { target: { value: 'We need Vue.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save job ad' }))
    expect(await screen.findByText(/This draft is out of date/)).toBeInTheDocument()
  })

  it('without job ad text, Check my fit is disabled and says why', async () => {
    fetchApplication.mockResolvedValue(application({ jobPosting: { ...application().jobPosting, rawText: null } }))
    renderPage()
    const section = await fitSection()
    expect(await within(section).findByRole('button', { name: 'Check my fit' })).toBeDisabled()
    expect(within(section).getByText(/Save the job ad text above first/)).toBeInTheDocument()
  })

  it('without a CV, points to My CV', async () => {
    fetchDocuments.mockResolvedValue([])
    renderPage()
    const section = await fitSection()
    expect(await within(section).findByRole('link', { name: 'Upload one on My CV' })).toHaveAttribute('href', '/cv')
    expect(within(section).queryByRole('button', { name: 'Check my fit' })).toBeNull()
  })

  it('checks the chosen CV and shows the report: score, quotes, missing skills, reasons', async () => {
    let finish
    startAnalysisRequest.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    renderPage()
    const section = await fitSection()
    const picker = await within(section).findByRole('combobox', { name: 'CV to compare' })
    expect(within(picker).getByRole('option', { name: 'Sample CV (text only)' })).toBeInTheDocument()
    fireEvent.change(picker, { target: { value: '2' } })
    expect(within(section).getByText('No report yet.')).toBeInTheDocument()

    fireEvent.click(within(section).getByRole('button', { name: 'Check my fit' }))
    await waitFor(() => expect(startAnalysisRequest).toHaveBeenCalledWith(5, 2))
    expect(await within(section).findByText('Checking your fit. This can take up to 30 seconds.')).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: 'Checking...' })).toBeDisabled()

    finish(analysis({ documentId: 2, documentFileName: null }))
    const report = await within(section).findByRole('article', { name: /Fit score: 68 out of 100 \(Partial fit\)/ })
    expect(within(report).getByText('React')).toBeInTheDocument()
    expect(within(report).getByText(/Skills: React, TypeScript/)).toBeInTheDocument()
    expect(within(report).getByRole('heading', { name: 'Missing (1)' })).toBeInTheDocument()
    expect(within(report).getByText('GraphQL')).toBeInTheDocument()
    expect(within(report).getByText('GraphQL is not.')).toBeInTheDocument()
    expect(within(report).getByText(/with Sample CV \(text only\) · openai\/gpt-oss-120b/)).toBeInTheDocument()
  })

  it('a failed check (AI busy) is announced, and the last good report stays', async () => {
    fetchAnalyses.mockResolvedValue([analysis()])
    startAnalysisRequest.mockResolvedValue(
      analysis({ id: 12, status: 'failed', report: null, error: 'AI is busy, try again in a minute.' }),
    )
    renderPage()
    const section = await fitSection()
    fireEvent.click(await within(section).findByRole('button', { name: 'Check my fit' }))

    expect(await within(section).findByRole('alert')).toHaveTextContent('AI is busy, try again in a minute.')
    expect(within(section).getByRole('article', { name: /Fit score: 68/ })).toBeInTheDocument()
  })

  it('a failed check found on loading is shown quietly, not announced', async () => {
    fetchAnalyses.mockResolvedValue([analysis({ id: 12, status: 'failed', report: null, error: 'AI is busy, try again in a minute.' })])
    renderPage()
    const section = await fitSection()
    expect(await within(section).findByText(/Your last check didn't finish: AI is busy/)).toBeInTheDocument()
    expect(within(section).queryByRole('alert')).toBeNull()
  })

  it('a refusal (daily cap) shows its message', async () => {
    startAnalysisRequest.mockRejectedValue(
      Object.assign(new Error("You've used your 10 fit analyses for today. Try again tomorrow."), { status: 429 }),
    )
    renderPage()
    const section = await fitSection()
    fireEvent.click(await within(section).findByRole('button', { name: 'Check my fit' }))
    expect(await within(section).findByRole('alert')).toHaveTextContent('used your 10 fit analyses')
  })

  it("the demo's seeded report says it is a sample", async () => {
    fetchAnalyses.mockResolvedValue([analysis({ model: 'sample', inputTokens: null, outputTokens: null, latencyMs: null })])
    renderPage()
    expect(await screen.findByText(/with ada-cv\.pdf · sample report made for the demo$/)).toBeInTheDocument()
  })

  it('an out-of-date report says so', async () => {
    fetchAnalyses.mockResolvedValue([analysis({ isOutdated: true })])
    renderPage()
    expect(await screen.findByText(/This report is out of date/)).toBeInTheDocument()
  })

  it('a report with nothing matched or missing says so instead of an empty list', async () => {
    const empty = { ...analysis().report, matched: [], missing: ['React'], required_skills: ['React'], score: 10 }
    fetchAnalyses.mockResolvedValue([analysis({ report: empty })])
    renderPage()
    expect(await screen.findByText(/None of the skills the ad asks for were found/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('article', { name: /Weak fit/ })).toBeInTheDocument())
  })
})
