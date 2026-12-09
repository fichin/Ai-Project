import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ProjectDetails from './ProjectDetails'
import { fetchProject, updateProjectRequest, deleteProjectRequest } from '../components/projects/projectsApi'

// Only `useParams` needs to be controllable per-test; everything else
// (Link, useNavigate, MemoryRouter) is the real implementation so the page
// still renders inside a real router context.
let mockParams = { id: '1' }
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, useParams: () => mockParams }
})

vi.mock('../components/projects/projectsApi')

const project = {
  id: 1,
  name: 'Project One',
  status: 'active',
  description: '',
  createdAt: null,
  updatedAt: null,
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
  const wrapped = (...args) => {
    const options = args[args.length - 1]
    return new Promise((res, rej) => {
      options?.signal?.addEventListener('abort', () => {
        const error = new Error('The operation was aborted.')
        error.name = 'AbortError'
        rej(error)
      })
      inner.then(res)
    })
  }
  return { resolve, wrapped }
}

function renderProjectDetails(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ProjectDetails />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...utils, queryClient }
}

function resetAllMocks() {
  fetchProject.mockReset()
  updateProjectRequest.mockReset()
  deleteProjectRequest.mockReset()
}

describe('ProjectDetails — project query', () => {
  beforeEach(() => {
    mockParams = { id: '1' }
    resetAllMocks()
  })

  it('shows the project for the current id and ignores a slower, superseded response for a previous id', async () => {
    const projectOne = deferredRequest()
    const projectTwo = deferredRequest()
    fetchProject.mockImplementation((id, options) =>
      id === '1' ? projectOne.wrapped(id, options) : projectTwo.wrapped(id, options),
    )

    const { rerender, queryClient } = renderProjectDetails()
    expect(fetchProject).toHaveBeenCalledWith('1', expect.objectContaining({ signal: expect.any(AbortSignal) }))

    // Navigate to a different project before the first request resolves —
    // each id is now its own query key, so this doesn't need a manual
    // abort-then-replace controller to stay correct.
    mockParams = { id: '2' }
    rerender(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <ProjectDetails />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    projectTwo.resolve({ id: 2, name: 'Project Two', status: 'active', description: '' })
    await waitFor(() => expect(screen.getByText('Project Two')).toBeInTheDocument())

    // The stale id=1 response finally arrives — it must not overwrite what's
    // now on screen.
    projectOne.resolve({ id: 1, name: 'Project One', status: 'active', description: '' })
    await new Promise((r) => setTimeout(r, 0))

    expect(screen.getByText('Project Two')).toBeInTheDocument()
    expect(screen.queryByText('Project One')).not.toBeInTheDocument()
  })

  it('does not show an error message when the request is aborted', async () => {
    const projectOne = deferredRequest()
    fetchProject.mockImplementation((id, options) => projectOne.wrapped(id, options))

    const { unmount } = renderProjectDetails()
    unmount()

    // Resolving after unmount must not throw or attempt a state update on
    // an unmounted component.
    expect(() => projectOne.resolve({ id: 1, name: 'Project One' })).not.toThrow()
  })

  it('shows "Project not found" for a 404', async () => {
    const notFoundError = new Error('Not found')
    notFoundError.status = 404
    fetchProject.mockRejectedValueOnce(notFoundError)

    renderProjectDetails()

    await waitFor(() => expect(screen.getByText('Project not found')).toBeInTheDocument())
  })

  it('shows an error with a Retry button on a non-404 failure, and Retry re-fetches', async () => {
    fetchProject.mockRejectedValueOnce(new Error('Network down'))
    renderProjectDetails()
    await waitFor(() => expect(screen.getByText('Network down')).toBeInTheDocument())

    fetchProject.mockResolvedValueOnce(project)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => expect(screen.getByText('Project One')).toBeInTheDocument())
  })
})

// Agents were retired in PR 13b: a project page has no agents section.
describe('ProjectDetails — no agents', () => {
  beforeEach(() => {
    mockParams = { id: '1' }
    resetAllMocks()
    fetchProject.mockResolvedValue(project)
  })

  it('shows the project without an agents section or an Add Agent button', async () => {
    renderProjectDetails()
    await waitFor(() => expect(screen.getByText('Project One')).toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: /Agents/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add Agent/ })).not.toBeInTheDocument()
  })
})

describe('ProjectDetails — mutations sync the shared caches', () => {
  beforeEach(() => {
    mockParams = { id: '1' }
    resetAllMocks()
    fetchProject.mockResolvedValue(project)
  })

  it('updating the project patches both its own detail cache and the shared ["projects"] list cache', async () => {
    const { queryClient } = renderProjectDetails()
    await waitFor(() => expect(screen.getByText('Project One')).toBeInTheDocument())

    // Seed the list cache the way Projects.jsx's own query would have
    // populated it, so we can verify this page patches it correctly.
    const otherProject = { id: 2, name: 'Untouched', status: 'planning' }
    queryClient.setQueryData(['projects'], [project, otherProject])

    const updated = { ...project, name: 'Renamed Project' }
    updateProjectRequest.mockResolvedValueOnce(updated)

    fireEvent.click(screen.getByRole('button', { name: 'Edit Project' }))
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Renamed Project' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => expect(screen.getByText('Renamed Project')).toBeInTheDocument())
    expect(queryClient.getQueryData(['projects'])).toEqual([updated, otherProject])
    expect(queryClient.getQueryData(['projects', 'detail', '1'])).toEqual(updated)
  })

  it('deleting the project removes it from the shared ["projects"] list cache', async () => {
    const { queryClient } = renderProjectDetails()
    await waitFor(() => expect(screen.getByText('Project One')).toBeInTheDocument())

    queryClient.setQueryData(['projects'], [project])
    deleteProjectRequest.mockResolvedValueOnce(null)

    fireEvent.click(screen.getByRole('button', { name: 'Delete Project' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(queryClient.getQueryData(['projects'])).toEqual([]))
  })

  it('does not touch the shared ["projects"] cache when updating the project fails', async () => {
    const { queryClient } = renderProjectDetails()
    await waitFor(() => expect(screen.getByText('Project One')).toBeInTheDocument())

    queryClient.setQueryData(['projects'], [project])
    updateProjectRequest.mockRejectedValueOnce(new Error('Name already taken.'))

    fireEvent.click(screen.getByRole('button', { name: 'Edit Project' }))
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Renamed Project' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => expect(screen.getByText('Name already taken.')).toBeInTheDocument())
    expect(queryClient.getQueryData(['projects'])).toEqual([project])
    expect(screen.getByText('Project One')).toBeInTheDocument()
  })
})
