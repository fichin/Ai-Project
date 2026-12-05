// axe-core on every state of the pipeline a user can reach. Each test fails
// with the rule and the element, e.g. "button-name: Buttons must have
// discernible text -> .application-card-delete".
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import Pipeline from './Pipeline'
import { ToastProvider } from '../components/toast/ToastProvider'
import { fetchApplications, updateApplicationRequest } from '../components/pipeline/applicationsApi'
import { axeViolations } from '../test/axe'

vi.mock('../components/pipeline/applicationsApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchApplications: vi.fn(),
  updateApplicationRequest: vi.fn(),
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

const board = () => [
  application(1, 'applied', { company: 'Northwind Labs', location: 'Remote', seniority: 'junior', url: 'https://jobs.example.com/1' }, { nextActionAt: '2026-12-08T09:00:00.000Z' }),
  application(2, 'interviewing', { company: 'Bluebird Health' }),
  application(3, 'offer'),
]

function renderPipeline() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>
          <Pipeline />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
}

// axe really analyses every element (about 0.9 s per run on its own here,
// several times that while the whole suite runs in parallel), so these tests
// get 15 s instead of Vitest's 5 s. That is the cost of the work itself, not
// a wait for something that might never happen.
describe('Pipeline accessibility (axe, WCAG A and AA)', { timeout: 15_000 }, () => {
  beforeEach(() => {
    fetchApplications.mockReset()
    updateApplicationRequest.mockReset()
  })

  it('the board with cards', async () => {
    fetchApplications.mockResolvedValue(board())
    renderPipeline()
    await screen.findByText('Northwind Labs')
    expect(await axeViolations()).toEqual([])
  })

  it('the board with a "Move to…" list open', async () => {
    fetchApplications.mockResolvedValue(board())
    renderPipeline()
    await screen.findByText('Northwind Labs')
    fireEvent.click(screen.getByRole('button', { name: 'Move to… (Northwind Labs)' }))
    expect(await axeViolations()).toEqual([])
  })

  it('the empty state', async () => {
    fetchApplications.mockResolvedValue([])
    renderPipeline()
    await screen.findByRole('heading', { name: 'Your pipeline is empty' })
    expect(await axeViolations()).toEqual([])
  })

  it('a search that matches nothing', async () => {
    fetchApplications.mockResolvedValue(board())
    renderPipeline()
    await screen.findByText('Northwind Labs')
    fireEvent.change(screen.getByRole('combobox', { name: 'Level' }), { target: { value: 'lead' } })
    await screen.findByRole('heading', { name: 'No applications match' })
    expect(await axeViolations()).toEqual([])
  })

  it('the "Add application" form, also while it shows an error', async () => {
    fetchApplications.mockResolvedValue([])
    renderPipeline()
    fireEvent.click(await screen.findByRole('button', { name: 'Add your first application' }))
    expect(await axeViolations()).toEqual([])

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add application' }))
    await within(screen.getByRole('dialog')).findByRole('alert')
    expect(await axeViolations()).toEqual([])
  })

  it('an error toast after a failed move', async () => {
    fetchApplications.mockResolvedValue(board())
    updateApplicationRequest.mockRejectedValue(new Error("Couldn't reach the server."))
    renderPipeline()
    await screen.findByText('Northwind Labs')
    fireEvent.click(screen.getByRole('button', { name: 'Move to… (Northwind Labs)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Offer' }))
    await screen.findByText(/Couldn't move Northwind Labs to Offer/)
    expect(await axeViolations()).toEqual([])
  })
})
