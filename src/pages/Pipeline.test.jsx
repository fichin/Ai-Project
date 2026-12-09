import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import Pipeline from './Pipeline'
import { ToastProvider } from '../components/toast/ToastProvider'
import {
  createApplicationRequest,
  deleteApplicationRequest,
  fetchApplications,
  updateApplicationRequest,
} from '../components/pipeline/applicationsApi'

// Only the requests are fake; the real query key stays (a full automock
// would turn it into an empty array).
vi.mock('../components/pipeline/applicationsApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchApplications: vi.fn(),
  updateApplicationRequest: vi.fn(),
  createApplicationRequest: vi.fn(),
  deleteApplicationRequest: vi.fn(),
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
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>
          <Pipeline />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
  return { ...utils, queryClient }
}

function column(name) {
  return screen.getByRole('region', { name: new RegExp(`^${name} \\d+$`) })
}

describe('Pipeline', () => {
  beforeEach(() => {
    fetchApplications.mockReset()
    updateApplicationRequest.mockReset()
    createApplicationRequest.mockReset()
    deleteApplicationRequest.mockReset()
  })

  it('is called "Applications" for people (the URL stays /pipeline)', async () => {
    fetchApplications.mockResolvedValue([])
    renderPipeline()
    expect(await screen.findByRole('heading', { level: 1, name: 'Applications' })).toBeInTheDocument()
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
    expect(within(card).queryByRole('link', { name: /View job ad/ })).toBeNull()
  })

  it("every card links to the application's page (job ad and fit check)", async () => {
    fetchApplications.mockResolvedValue([application(1, 'saved')])
    renderPipeline()

    const card = (await screen.findByRole('heading', { name: 'Company 1' })).closest('article')
    const link = within(card).getByRole('link', { name: /^Job ad and AI helpers for .* at Company 1$/ })
    expect(link).toHaveAttribute('href', '/pipeline/1')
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
    expect(await screen.findByText("Couldn't reach the server.")).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Company 1')).toBeInTheDocument()
    expect(fetchApplications).toHaveBeenCalledTimes(2)
  })

  describe('search and the level filter', () => {
    const three = () => [
      application(1, 'applied', { company: 'Northwind Labs', title: 'Junior Frontend Developer', seniority: 'junior' }),
      application(2, 'applied', { company: 'Bluebird Health', title: 'Frontend Engineer', seniority: 'mid' }),
      application(3, 'offer', { company: 'Quill & Co', title: 'Frontend Intern', seniority: 'intern' }),
    ]

    it('typing filters the board once typing pauses, and says how many are shown', async () => {
      fetchApplications.mockResolvedValue(three())
      renderPipeline()
      await screen.findByText('Northwind Labs')

      fireEvent.change(screen.getByRole('searchbox', { name: 'Search applications' }), { target: { value: 'north' } })
      // Not yet: the board waits for typing to pause.
      expect(screen.getByText('Bluebird Health')).toBeInTheDocument()

      await waitFor(() => expect(screen.queryByText('Bluebird Health')).toBeNull())
      expect(screen.getByText('Northwind Labs')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Applied 1' })).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Offer 0' })).toBeInTheDocument()
      expect(screen.getByText('Showing 1 of 3 applications')).toBeInTheDocument()
    })

    it('the level filter shows only that level', async () => {
      fetchApplications.mockResolvedValue(three())
      renderPipeline()
      await screen.findByText('Northwind Labs')

      fireEvent.change(screen.getByRole('combobox', { name: 'Level' }), { target: { value: 'intern' } })

      expect(screen.getByText('Quill & Co')).toBeInTheDocument()
      expect(screen.queryByText('Northwind Labs')).toBeNull()
      expect(screen.getByText('Showing 1 of 3 applications')).toBeInTheDocument()
    })

    it('when nothing matches: a clear message, and Clear filters brings everything back with focus in the search box', async () => {
      fetchApplications.mockResolvedValue(three())
      renderPipeline()
      await screen.findByText('Northwind Labs')

      fireEvent.change(screen.getByRole('searchbox', { name: 'Search applications' }), { target: { value: 'zzz' } })
      expect(await screen.findByRole('heading', { name: 'No applications match' })).toBeInTheDocument()
      expect(screen.queryByRole('region')).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))

      expect(await screen.findByText('Bluebird Health')).toBeInTheDocument()
      const search = screen.getByRole('searchbox', { name: 'Search applications' })
      expect(search).toHaveValue('')
      expect(document.activeElement).toBe(search)
      expect(screen.queryByText(/Showing/)).toBeNull()
    })

    it('no toolbar on an empty pipeline: there is nothing to search', async () => {
      fetchApplications.mockResolvedValue([])
      renderPipeline()
      await screen.findByRole('heading', { name: 'Your pipeline is empty' })
      expect(screen.queryByRole('searchbox')).toBeNull()
    })
  })

  describe('adding an application', () => {
    // Only inside the form: the cards' "Delete Company 1" buttons also have
    // "Company" in their names.
    function fillIn(label, value) {
      const field = within(screen.getByRole('dialog')).getByLabelText(label, { exact: false })
      fireEvent.change(field, { target: { value } })
    }

    it('from the empty state: the form adds the card to the chosen column and confirms it', async () => {
      fetchApplications.mockResolvedValue([])
      createApplicationRequest.mockImplementation(async (fields) =>
        application(7, fields.status, { company: fields.company, title: fields.title }),
      )
      renderPipeline()

      fireEvent.click(await screen.findByRole('button', { name: 'Add your first application' }))
      const dialog = screen.getByRole('dialog', { name: 'Add application' })
      expect(within(dialog).getByLabelText('Company')).toHaveFocus()

      fillIn('Company', '  Northwind Labs  ')
      fillIn('Job title', 'Junior Frontend Developer')
      fillIn('Link to the job ad', 'https://jobs.example.com/1')
      fireEvent.change(within(dialog).getByLabelText('Column'), { target: { value: 'applied' } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add application' }))

      // The page was on the empty state, so the board itself appears now.
      await waitFor(() => expect(within(column('Applied')).getByText('Northwind Labs')).toBeInTheDocument())
      expect(createApplicationRequest).toHaveBeenCalledWith({
        company: 'Northwind Labs',
        title: 'Junior Frontend Developer',
        url: 'https://jobs.example.com/1',
        location: undefined,
        seniority: undefined,
        status: 'applied',
      })
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByText('Added Northwind Labs to Applied.')).toBeInTheDocument()
    })

    it('from the header on a full board, and the new card goes first in its column', async () => {
      fetchApplications.mockResolvedValue([application(1, 'saved')])
      createApplicationRequest.mockResolvedValue(application(2, 'saved', { company: 'Newest Co' }))
      renderPipeline()
      await screen.findByText('Company 1')

      fireEvent.click(screen.getByRole('button', { name: '+ Add application' }))
      fillIn('Company', 'Newest Co')
      fillIn('Job title', 'Frontend Developer')
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add application' }))

      await waitFor(() =>
        expect(within(column('Saved')).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
          'Newest Co',
          'Company 1',
        ]),
      )
    })

    it('missing fields and a non-web link are explained, and nothing is sent', async () => {
      fetchApplications.mockResolvedValue([])
      renderPipeline()
      fireEvent.click(await screen.findByRole('button', { name: 'Add your first application' }))
      const dialog = screen.getByRole('dialog')
      const add = within(dialog).getByRole('button', { name: 'Add application' })

      fireEvent.click(add)
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Company is required.')

      fillIn('Company', 'Acme')
      fireEvent.click(add)
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Job title is required.')

      fillIn('Job title', 'Developer')
      fillIn('Link to the job ad', 'javascript:alert(1)')
      fireEvent.click(add)
      expect(within(dialog).getByRole('alert')).toHaveTextContent('The link must be a full web address')
      expect(createApplicationRequest).not.toHaveBeenCalled()
    })

    it("the server's refusal stays in the form, with what was typed", async () => {
      fetchApplications.mockResolvedValue([])
      createApplicationRequest.mockRejectedValue(
        new Error('Demo accounts can track up to 30 applications. Create a free account to add more.'),
      )
      renderPipeline()
      fireEvent.click(await screen.findByRole('button', { name: 'Add your first application' }))

      fillIn('Company', 'Acme')
      fillIn('Job title', 'Developer')
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add application' }))

      const dialog = await screen.findByRole('dialog')
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Demo accounts can track up to 30 applications.')
      expect(within(dialog).getByLabelText('Company')).toHaveValue('Acme')
    })
  })

  describe('deleting an application', () => {
    it('asks first, then removes the card, confirms it and puts focus on the column', async () => {
      fetchApplications.mockResolvedValue([
        application(1, 'applied', { company: 'Northwind Labs', title: 'Junior Frontend Developer' }),
        application(2, 'applied'),
      ])
      deleteApplicationRequest.mockResolvedValue(null)
      renderPipeline()
      await screen.findByText('Northwind Labs')

      fireEvent.click(screen.getByRole('button', { name: 'Delete Northwind Labs' }))
      const dialog = screen.getByRole('dialog', { name: 'Delete application' })
      expect(dialog).toHaveTextContent(
        "Delete Northwind Labs (Junior Frontend Developer)? This removes the job, the application and its history. It can't be undone.",
      )
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

      await waitFor(() => expect(screen.queryByText('Northwind Labs', { selector: 'h3' })).toBeNull())
      expect(deleteApplicationRequest).toHaveBeenCalledWith(1)
      expect(screen.getByRole('heading', { name: 'Applied 1' })).toBeInTheDocument()
      expect(screen.getByText('Deleted Northwind Labs.')).toBeInTheDocument()
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Applied 1' })))
    })

    it('Cancel keeps the card and sends nothing', async () => {
      fetchApplications.mockResolvedValue([application(1, 'saved')])
      renderPipeline()
      await screen.findByText('Company 1')

      fireEvent.click(screen.getByRole('button', { name: 'Delete Company 1' }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByText('Company 1')).toBeInTheDocument()
      expect(deleteApplicationRequest).not.toHaveBeenCalled()
    })

    it('a failed delete keeps the card and shows the reason in the dialog', async () => {
      fetchApplications.mockResolvedValue([application(1, 'saved')])
      deleteApplicationRequest.mockRejectedValue(new Error("Couldn't reach the server."))
      renderPipeline()
      await screen.findByText('Company 1')

      fireEvent.click(screen.getByRole('button', { name: 'Delete Company 1' }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

      expect(await within(screen.getByRole('dialog')).findByText("Couldn't reach the server.")).toBeInTheDocument()
      expect(within(column('Saved')).getByText('Company 1')).toBeInTheDocument()
    })
  })

  describe('moving a card with the "Move to…" menu', () => {
    // A request we finish by hand, to look at the board while it's in flight.
    function deferred() {
      let resolve
      let reject
      const promise = new Promise((res, rej) => {
        resolve = res
        reject = rej
      })
      return { promise, resolve, reject }
    }

    function openMoveMenu(company) {
      fireEvent.click(screen.getByRole('button', { name: `Move to… (${company})` }))
      return screen.getByRole('list', { name: `Move ${company} to` })
    }

    it('offers every other column, and Escape closes it with focus back on the button', async () => {
      fetchApplications.mockResolvedValue([application(1, 'applied')])
      renderPipeline()
      await screen.findByText('Company 1')

      const menu = openMoveMenu('Company 1')
      expect(within(menu).getAllByRole('button').map((b) => b.textContent)).toEqual([
        'Saved',
        'Interviewing',
        'Offer',
        'Rejected',
        'Withdrawn',
      ])

      fireEvent.keyDown(within(menu).getByRole('button', { name: 'Offer' }), { key: 'Escape' })
      expect(screen.queryByRole('list', { name: 'Move Company 1 to' })).toBeNull()
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move to… (Company 1)' }))
    })

    it('moves the card at once, before the server answers, and saves the new status', async () => {
      fetchApplications.mockResolvedValue([application(1, 'applied'), application(2, 'applied')])
      const request = deferred()
      updateApplicationRequest.mockReturnValue(request.promise)
      renderPipeline()
      await screen.findByText('Company 1')

      fireEvent.click(within(openMoveMenu('Company 1')).getByRole('button', { name: 'Interviewing' }))

      // onMutate first cancels any refetch (one await), then moves the card;
      // the request is still unanswered here.
      expect(await within(column('Interviewing')).findByText('Company 1')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Applied 1' })).toBeInTheDocument()
      // TanStack sends the request a moment after onMutate; the card already moved.
      await waitFor(() => expect(updateApplicationRequest).toHaveBeenCalledWith(1, { status: 'interviewing' }))

      await act(async () => request.resolve({ ...application(1, 'interviewing') }))
    })

    it('keeps keyboard focus on the moved card', async () => {
      fetchApplications.mockResolvedValue([application(1, 'applied')])
      updateApplicationRequest.mockReturnValue(new Promise(() => {}))
      renderPipeline()
      await screen.findByText('Company 1')

      fireEvent.click(within(openMoveMenu('Company 1')).getByRole('button', { name: 'Offer' }))

      const trigger = await within(column('Offer')).findByRole('button', { name: 'Move to… (Company 1)' })
      await waitFor(() => expect(document.activeElement).toBe(trigger))
    })

    it('puts the card back and explains why when the server refuses', async () => {
      fetchApplications.mockResolvedValue([application(1, 'applied', { company: 'Northwind Labs' })])
      const request = deferred()
      updateApplicationRequest.mockReturnValue(request.promise)
      renderPipeline()
      await screen.findByText('Northwind Labs')

      fireEvent.click(within(openMoveMenu('Northwind Labs')).getByRole('button', { name: 'Offer' }))
      expect(await within(column('Offer')).findByText('Northwind Labs')).toBeInTheDocument()

      await act(async () => request.reject(new Error("Couldn't reach the server.")))

      expect(within(column('Applied')).getByText('Northwind Labs')).toBeInTheDocument()
      expect(within(column('Offer')).queryByText('Northwind Labs')).toBeNull()
      expect(screen.getByText("Couldn't move Northwind Labs to Offer. Couldn't reach the server.")).toBeInTheDocument()
      const trigger = within(column('Applied')).getByRole('button', { name: 'Move to… (Northwind Labs)' })
      await waitFor(() => expect(document.activeElement).toBe(trigger))
    })

    it('a failed move puts back only its own card, not one moved in the meantime', async () => {
      fetchApplications.mockResolvedValue([application(1, 'applied'), application(2, 'saved')])
      const first = deferred()
      const second = deferred()
      updateApplicationRequest.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      renderPipeline()
      await screen.findByText('Company 1')

      fireEvent.click(within(openMoveMenu('Company 1')).getByRole('button', { name: 'Offer' }))
      fireEvent.click(within(openMoveMenu('Company 2')).getByRole('button', { name: 'Applied' }))
      await act(async () => first.reject(new Error('Server error.')))

      expect(within(column('Applied')).getByText('Company 1')).toBeInTheDocument()
      expect(within(column('Applied')).getByText('Company 2')).toBeInTheDocument()
    })

    // Like switching back to the tab: a refetch is already on its way with
    // the list from before the move. It must not land on top of the move.
    it('a refetch already in flight does not undo the move when it comes back', async () => {
      const oldList = [application(1, 'applied')]
      const refetch = deferred()
      fetchApplications.mockResolvedValueOnce(oldList).mockReturnValueOnce(refetch.promise)
      updateApplicationRequest.mockReturnValue(new Promise(() => {}))
      const { queryClient } = renderPipeline()
      await screen.findByText('Company 1')

      act(() => {
        queryClient.invalidateQueries({ queryKey: ['applications'] })
      })
      await waitFor(() => expect(fetchApplications).toHaveBeenCalledTimes(2))

      fireEvent.click(within(openMoveMenu('Company 1')).getByRole('button', { name: 'Offer' }))
      await waitFor(() => expect(within(column('Offer')).getByText('Company 1')).toBeInTheDocument())

      await act(async () => refetch.resolve(oldList))
      // TanStack delivers results on a short timer: wait until the refetch has
      // really finished (or been cancelled) before looking, or this test
      // would pass even when the old list lands on top of the move.
      await waitFor(() => expect(queryClient.getQueryState(['applications']).fetchStatus).toBe('idle'))
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

      expect(within(column('Offer')).getByText('Company 1')).toBeInTheDocument()
      expect(within(column('Applied')).queryByText('Company 1')).toBeNull()
    })

    it('refetches from the server only after the last move has finished', async () => {
      fetchApplications.mockResolvedValue([application(1, 'applied'), application(2, 'saved')])
      const first = deferred()
      const second = deferred()
      updateApplicationRequest.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      renderPipeline()
      await screen.findByText('Company 1')
      expect(fetchApplications).toHaveBeenCalledTimes(1)

      fireEvent.click(within(openMoveMenu('Company 1')).getByRole('button', { name: 'Offer' }))
      fireEvent.click(within(openMoveMenu('Company 2')).getByRole('button', { name: 'Applied' }))

      await act(async () => first.resolve(application(1, 'offer')))
      expect(fetchApplications).toHaveBeenCalledTimes(1)

      await act(async () => second.resolve(application(2, 'applied')))
      await waitFor(() => expect(fetchApplications).toHaveBeenCalledTimes(2))
    })
  })

  // A whole keyboard drop can't be tested in jsdom: dnd-kit decides which
  // column a card is over from measured rectangles, and jsdom measures every
  // element as 0x0. The rules are unit-tested in pipelineDnd.test.js, the
  // drop is checked in a real browser, and the "Move to…" tests above cover
  // the keyboard path.
  describe('dragging a card with the keyboard', () => {
    // dnd-kit starts listening for the next key a tick after the pick-up
    // (so the Space that picked the card up isn't also read as a drop).
    const dndKitListening = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    // What dnd-kit has said in its live region.
    const spoken = () => [...document.querySelectorAll('[aria-live]')].map((node) => node.textContent).join(' ')

    it('Escape cancels: the card stays where it was and nothing is saved', async () => {
      fetchApplications.mockResolvedValue([application(1, 'applied', { company: 'Northwind Labs' })])
      renderPipeline()

      const handle = await screen.findByRole('button', { name: 'Drag Northwind Labs' })
      act(() => handle.focus())
      fireEvent.keyDown(handle, { code: 'Space', key: ' ' })
      await dndKitListening()
      fireEvent.keyDown(document.activeElement, { code: 'Escape', key: 'Escape' })
      await act(async () => {})

      expect(spoken()).toContain('Cancelled. Northwind Labs stays in Applied.')
      expect(within(column('Applied')).getByText('Northwind Labs')).toBeInTheDocument()
      expect(updateApplicationRequest).not.toHaveBeenCalled()
    })

    it('the handle tells a screen reader it can be dragged, and how', async () => {
      fetchApplications.mockResolvedValue([application(1, 'applied', { company: 'Northwind Labs' })])
      renderPipeline()

      const handle = await screen.findByRole('button', { name: 'Drag Northwind Labs' })
      expect(handle).toHaveAttribute('aria-roledescription', 'draggable')
      const instructions = document.getElementById(handle.getAttribute('aria-describedby'))
      expect(instructions).toHaveTextContent('press Space to pick it up')
    })
  })
})
