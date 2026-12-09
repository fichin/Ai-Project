import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AiHelpers from './AiHelpers'
import { ToastProvider } from '../toast/ToastProvider'
import { fetchHelperRuns, startHelperRunRequest } from './helpersApi'
import { fetchDocuments } from '../cv/cvApi'

vi.mock('./helpersApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchHelperRuns: vi.fn(),
  startHelperRunRequest: vi.fn(),
}))
vi.mock('../cv/cvApi', async (importOriginal) => ({ ...(await importOriginal()), fetchDocuments: vi.fn() }))

const APPLICATION = { id: 5, jobPosting: { id: 50, company: 'Acme', rawText: 'We need React.' } }
const CVS = [
  { id: 1, fileName: 'ada-cv.pdf' },
  { id: 2, fileName: null },
]

function run(fields = {}) {
  return {
    id: 21,
    helper: 'cv_tailor',
    documentId: 1,
    documentFileName: 'ada-cv.pdf',
    status: 'succeeded',
    output: {
      bullets: [
        { skill: 'React', text: 'Built a React kanban board used by 40 people.', evidence: ['Built a kanban board with React, used by 40 people.'] },
        { skill: 'Testing', text: 'Tested the board with Vitest.', evidence: ['Skills: React, TypeScript, Vitest'] },
      ],
    },
    error: null,
    model: 'openai/gpt-oss-120b',
    promptVersion: 'cv-tailor.v1',
    inputTokens: 900,
    outputTokens: 300,
    latencyMs: 3100,
    costUsd: 0,
    createdAt: '2026-12-08T10:00:00.000Z',
    isOutdated: false,
    ...fields,
  }
}

const LETTER = run({
  id: 22,
  helper: 'cover_letter',
  promptVersion: 'cover-letter.v1',
  output: {
    paragraphs: [
      { text: 'I am applying for the Junior Frontend Developer role.', evidence: ['Junior Frontend Developer'] },
      { text: 'I built a kanban board with React.', evidence: ['Built a kanban board with React, used by 40 people.'] },
    ],
  },
})

const PREP = run({
  id: 24,
  helper: 'interview_coach',
  promptVersion: 'interview-coach.v1',
  output: {
    questions: [
      {
        question: 'Tell me about a React project you built.',
        jobAdQuotes: ['We need React.'],
        answerPoints: [{ text: 'I built a kanban board used by 40 people.', evidence: ['Built a kanban board with React, used by 40 people.'] }],
        gap: '',
      },
      {
        question: 'Have you used GraphQL?',
        jobAdQuotes: ['GraphQL is a plus.'],
        answerPoints: [],
        gap: 'GraphQL is not in your CV. Say so, and how you would learn it.',
      },
    ],
  },
})

function renderHelpers(application = APPLICATION) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>
          <AiHelpers application={application} />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
}

const section = async () => (await screen.findByRole('heading', { name: 'AI helpers' })).closest('section')

describe('AI helpers on the application page', () => {
  beforeEach(() => {
    fetchDocuments.mockReset().mockResolvedValue(CVS)
    fetchHelperRuns.mockReset().mockResolvedValue([])
    startHelperRunRequest.mockReset()
  })

  it('explains that drafts only use the CV, and offers all three helpers', async () => {
    renderHelpers()
    const card = await section()
    expect(within(card).getByText(/based only on your CV/)).toBeInTheDocument()
    expect(await within(card).findByRole('button', { name: 'Tailor my CV bullets' })).toBeEnabled()
    expect(within(card).getByRole('button', { name: 'Draft a cover letter' })).toBeEnabled()
    expect(within(card).getByRole('button', { name: 'Prepare for the interview' })).toBeEnabled()
    expect(within(card).getByText('No CV bullets yet.')).toBeInTheDocument()
    expect(within(card).getByText('No cover letter yet.')).toBeInTheDocument()
    expect(within(card).getByText('No interview prep yet.')).toBeInTheDocument()
  })

  it('without job ad text, the helpers are disabled and say why', async () => {
    renderHelpers({ ...APPLICATION, jobPosting: { ...APPLICATION.jobPosting, rawText: '' } })
    const card = await section()
    expect(await within(card).findByRole('button', { name: 'Tailor my CV bullets' })).toBeDisabled()
    expect(within(card).getByRole('button', { name: 'Draft a cover letter' })).toBeDisabled()
    expect(within(card).getByRole('button', { name: 'Prepare for the interview' })).toBeDisabled()
    expect(within(card).getByText(/Save the job ad text above first/)).toBeInTheDocument()
  })

  it('without a CV, points to My CV', async () => {
    fetchDocuments.mockResolvedValue([])
    renderHelpers()
    const card = await section()
    expect(await within(card).findByRole('link', { name: 'Add a CV on My CV' })).toHaveAttribute('href', '/cv')
    expect(within(card).queryByRole('button', { name: 'Tailor my CV bullets' })).toBeNull()
  })

  it('tailors bullets with the chosen CV and shows each with its CV quotes and skill', async () => {
    let finish
    startHelperRunRequest.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    renderHelpers()
    const card = await section()
    fireEvent.change(await within(card).findByRole('combobox', { name: 'CV to use' }), { target: { value: '2' } })
    fireEvent.click(within(card).getByRole('button', { name: 'Tailor my CV bullets' }))

    await waitFor(() => expect(startHelperRunRequest).toHaveBeenCalledWith(5, 'cv_tailor', 2))
    expect(await within(card).findByText('Writing CV bullets for this job. This can take up to 30 seconds.')).toBeInTheDocument()
    // One helper at a time: both buttons wait.
    expect(within(card).getByRole('button', { name: 'Draft a cover letter' })).toBeDisabled()

    finish(run({ documentId: 2, documentFileName: null }))
    const result = await within(card).findByRole('article', { name: 'Tailored CV bullets' })
    expect(within(result).getByText('Built a React kanban board used by 40 people.')).toBeInTheDocument()
    expect(within(result).getByText(/Built a kanban board with React, used by 40 people\./)).toBeInTheDocument()
    expect(within(result).getByText('For: React')).toBeInTheDocument()
    expect(within(result).getByText(/with Sample CV \(text only\) · openai\/gpt-oss-120b/)).toBeInTheDocument()
  })

  // The list is newest first: after running a helper again, its new draft shows.
  it('with two drafts of the same helper, the newer one is shown', async () => {
    const older = run({ id: 20, createdAt: '2026-12-07T10:00:00.000Z', output: { bullets: [{ skill: 'React', text: 'The older bullet.', evidence: ['Skills: React'] }] } })
    fetchHelperRuns.mockResolvedValue([run(), older])
    renderHelpers()
    const result = await screen.findByRole('article', { name: 'Tailored CV bullets' })
    expect(within(result).getByText('Built a React kanban board used by 40 people.')).toBeInTheDocument()
    expect(within(result).queryByText('The older bullet.')).toBeNull()
  })

  it('shows a saved cover letter, paragraph by paragraph, with its quotes', async () => {
    fetchHelperRuns.mockResolvedValue([LETTER])
    renderHelpers()
    const letter = await screen.findByRole('article', { name: 'Cover letter draft' })
    expect(within(letter).getByText('I am applying for the Junior Frontend Developer role.')).toBeInTheDocument()
    expect(within(letter).getAllByText(/From your CV:/)).toHaveLength(2)
  })

  it('shows interview prep: each question with its job ad quote, CV-quoted answer points and the gap', async () => {
    fetchHelperRuns.mockResolvedValue([PREP])
    renderHelpers()
    const prep = await screen.findByRole('article', { name: 'Interview prep' })
    const [react, graphql] = within(prep).getAllByRole('heading', { level: 4 })
    expect(react).toHaveTextContent('Tell me about a React project you built.')
    expect(graphql).toHaveTextContent('Have you used GraphQL?')
    const [adQuote, secondAdQuote] = within(prep).getAllByText('From the job ad:').map((label) => label.closest('blockquote'))
    expect(adQuote).toHaveTextContent('We need React.')
    expect(secondAdQuote).toHaveTextContent('GraphQL is a plus.')
    expect(within(prep).getByText('I built a kanban board used by 40 people.')).toBeInTheDocument()
    expect(within(prep).getByText('From your CV:').closest('blockquote')).toHaveTextContent('used by 40 people.')
    expect(within(prep).getByText(/GraphQL is not in your CV/)).toHaveTextContent(/^To prepare:/)
  })

  // A partial match: the CV answers part of the question, and the gap says
  // what is still missing. Both must show.
  it('a question with answer points and a gap shows both', async () => {
    const both = {
      question: 'How would you mentor our interns?',
      jobAdQuotes: ['You will mentor interns.'],
      answerPoints: [{ text: 'I taught 12 children at Code Club.', evidence: ['Taught 12 children at Code Club.'] }],
      gap: 'Your CV shows teaching children, not developers: say how it carries over.',
    }
    fetchHelperRuns.mockResolvedValue([{ ...PREP, output: { questions: [both] } }])
    renderHelpers()
    const prep = await screen.findByRole('article', { name: 'Interview prep' })
    expect(within(prep).getByText('I taught 12 children at Code Club.')).toBeInTheDocument()
    expect(within(prep).getByText(/teaching children, not developers/)).toHaveTextContent(/^To prepare:/)
  })

  it('runs the interview coach with the chosen CV', async () => {
    startHelperRunRequest.mockResolvedValue(PREP)
    renderHelpers()
    const card = await section()
    fireEvent.click(await within(card).findByRole('button', { name: 'Prepare for the interview' }))
    await waitFor(() => expect(startHelperRunRequest).toHaveBeenCalledWith(5, 'interview_coach', 1))
    expect(await within(card).findByRole('article', { name: 'Interview prep' })).toBeInTheDocument()
  })

  it('copies the interview prep as plain text: questions, points and gaps, no quotes', async () => {
    const writeText = vi.fn().mockResolvedValue()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    fetchHelperRuns.mockResolvedValue([PREP])
    renderHelpers()
    const prep = await screen.findByRole('article', { name: 'Interview prep' })
    fireEvent.click(within(prep).getByRole('button', { name: 'Copy the prep' }))
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        [
          '1. Tell me about a React project you built.',
          '- I built a kanban board used by 40 people.',
          '',
          '2. Have you used GraphQL?',
          'To prepare: GraphQL is not in your CV. Say so, and how you would learn it.',
        ].join('\n'),
      ),
    )
    expect(await screen.findByText('Copied the interview prep.')).toBeInTheDocument()
  })

  it('copies the text alone, without the quotes, and says so', async () => {
    const writeText = vi.fn().mockResolvedValue()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    fetchHelperRuns.mockResolvedValue([run(), LETTER])
    renderHelpers()

    const bullets = await screen.findByRole('article', { name: 'Tailored CV bullets' })
    fireEvent.click(within(bullets).getByRole('button', { name: 'Copy the bullets' }))
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('- Built a React kanban board used by 40 people.\n- Tested the board with Vitest.'),
    )
    expect(await screen.findByText('Copied the bullets.')).toBeInTheDocument()

    const letter = screen.getByRole('article', { name: 'Cover letter draft' })
    fireEvent.click(within(letter).getByRole('button', { name: 'Copy the letter' }))
    await waitFor(() =>
      expect(writeText).toHaveBeenLastCalledWith(
        'I am applying for the Junior Frontend Developer role.\n\nI built a kanban board with React.',
      ),
    )
  })

  it('a failed run (AI busy) is announced, and the last good result stays', async () => {
    fetchHelperRuns.mockResolvedValue([run()])
    startHelperRunRequest.mockResolvedValue(run({ id: 23, status: 'failed', output: null, error: 'AI is busy, try again in a minute.' }))
    renderHelpers()
    const card = await section()
    fireEvent.click(await within(card).findByRole('button', { name: 'Tailor my CV bullets' }))

    expect(await within(card).findByRole('alert')).toHaveTextContent('AI is busy, try again in a minute.')
    expect(within(card).getByRole('article', { name: 'Tailored CV bullets' })).toBeInTheDocument()
  })

  it('a failed run found on loading is shown quietly, not announced', async () => {
    fetchHelperRuns.mockResolvedValue([
      run({ id: 23, helper: 'cover_letter', status: 'failed', output: null, error: 'AI is busy, try again in a minute.' }),
    ])
    renderHelpers()
    const card = await section()
    expect(await within(card).findByText(/Your last cover letter didn't finish: AI is busy/)).toBeInTheDocument()
    expect(within(card).queryByRole('alert')).toBeNull()
  })

  it('a refusal (the daily cap) shows its message', async () => {
    startHelperRunRequest.mockRejectedValue(
      Object.assign(new Error("You've used your 10 AI helper runs for today. Try again tomorrow."), { status: 429 }),
    )
    renderHelpers()
    const card = await section()
    fireEvent.click(await within(card).findByRole('button', { name: 'Draft a cover letter' }))
    expect(await within(card).findByRole('alert')).toHaveTextContent('used your 10 AI helper runs')
  })

  it('an out-of-date result says so; the demo sample says it is a sample', async () => {
    fetchHelperRuns.mockResolvedValue([run({ isOutdated: true, model: 'sample', inputTokens: null, outputTokens: null, latencyMs: null })])
    renderHelpers()
    const result = await screen.findByRole('article', { name: 'Tailored CV bullets' })
    expect(within(result).getByText(/out of date/)).toBeInTheDocument()
    expect(within(result).getByText(/sample made for the demo$/)).toBeInTheDocument()
  })
})
