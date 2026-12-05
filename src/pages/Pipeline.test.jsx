import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import Pipeline from './Pipeline'
import { fetchApplications } from '../components/pipeline/applicationsApi'

// Only the requests are fake; the real query key stays (a full automock
// would turn it into an empty array).
vi.mock('../components/pipeline/applicationsApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchApplications: vi.fn(),
}))

function application(id, status, posting = {}, fields = {}) {
  return {
    id,
    status,
    appliedAt: null,
    nextActionAt: null,
    notes: null,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    jobPosting: { id: id + 100, company: `Company ${id}`, title: 'Frontend Developer', url: null, location: null, seniority: null, ...posting },
    ...fields,
  }
}

function renderPipeline() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Pipeline />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function column(name) {
  return screen.getByRole('region', { name: new RegExp(`^${name} \\d+$`) })
}

describe('Pipeline', () => {
  beforeEach(() => {
    fetchApplications.mockReset()
  })

  it('shows six columns in pipeline order, each with its count', async () => {
    fetchApplications.mockResolvedValue([
      application(1, 'applied'),
      application(2, 'applied'),
      application(3, 'offer'),
    ])
    renderPipeline()

    const headings = await screen.findAllByRole('heading', { level: 2 })
    expect(headings.map((h) => h.textContent)).toEqual([
      'Saved 0',
      'Applied 2',
      'Interviewing 0',
      'Offer 1',
      'Rejected 0',
      'Withdrawn 0',
    ])
  })

  it('puts each card in the column of its status', async () => {
    fetchApplications.mockResolvedValue([application(1, 'interviewing'), application(2, 'saved')])
    renderPipeline()

    await screen.findByText('Company 1')
    expect(within(column('Interviewing')).getByText('Company 1')).toBeInTheDocument()
    expect(within(column('Saved')).getByText('Company 2')).toBeInTheDocument()
    expect(within(column('Offer')).getByText('Nothing here yet')).toBeInTheDocument()
    expect(within(column('Interviewing')).getAllByRole('listitem')).toHaveLength(1)
  })

  it('a card shows the job, where, the next action, and a safe link to the ad', async () => {
    fetchApplications.mockResolvedValue([
      application(
        1,
        'applied',
        { company: 'Northwind Labs', title: 'Junior Frontend Developer', location: 'Remote (EU)', seniority: 'junior', url: 'https://jobs.example.com/1' },
        { nextActionAt: '2026-12-08T09:00:00.000Z' },
      ),
    ])
    renderPipeline()

    const card = (await screen.findByRole('heading', { name: 'Northwind Labs' })).closest('article')
    expect(within(card).getByText('Junior Frontend Developer')).toBeInTheDocument()
    expect(within(card).getByText('Remote (EU) · Junior')).toBeInTheDocument()
    // In the visitor's own language and format, so the test builds the
    // expected text the same way instead of assuming English.
    const expectedDate = new Date('2026-12-08T09:00:00.000Z').toLocaleString(undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    })
    expect(within(card).getByText('Next:').parentElement).toHaveTextContent(`Next: ${expectedDate}`)

    const link = within(card).getByRole('link', {
      name: 'View job ad for Junior Frontend Developer at Northwind Labs (opens in a new tab)',
    })
    expect(link).toHaveAttribute('href', 'https://jobs.example.com/1')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('leaves out what a card does not have', async () => {
    fetchApplications.mockResolvedValue([application(1, 'saved')])
    renderPipeline()

    const card = (await screen.findByRole('heading', { name: 'Company 1' })).closest('article')
    expect(within(card).queryByText(/Next:/)).toBeNull()
    expect(within(card).queryByRole('link')).toBeNull()
  })

  it('shows the empty state when there are no applications at all', async () => {
    fetchApplications.mockResolvedValue([])
    renderPipeline()

    expect(await screen.findByRole('heading', { name: 'Your pipeline is empty' })).toBeInTheDocument()
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('shows a loading message, then an error with Retry that loads again', async () => {
    fetchApplications.mockRejectedValueOnce(new Error("Couldn't reach the server.")).mockResolvedValueOnce([application(1, 'saved')])
    renderPipeline()

    expect(screen.getByText('Loading applications...')).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach the server.")

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Company 1')).toBeInTheDocument()
    expect(fetchApplications).toHaveBeenCalledTimes(2)
  })
})
