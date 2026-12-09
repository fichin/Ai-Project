import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Button from '../components/Button'
import ConfirmDialog from '../components/ConfirmDialog'
import ProjectFormModal from '../components/projects/ProjectFormModal'
import { STATUS_LABELS } from '../components/projects/projectsData'
import { fetchProject, updateProjectRequest, deleteProjectRequest } from '../components/projects/projectsApi'
import { formatDate } from '../lib/formatDate'
import './ProjectDetails.css'

// The list key Projects.jsx already reads/writes — reusing it here (rather
// than a page-local cache) is what keeps a project change made from this
// page visible on that page without a manual reload, and vice versa.
const PROJECTS_LIST_KEY = ['projects']

// SQLite's datetime('now') returns UTC timestamps like "2026-09-08 14:06:39"
// (no offset) — same convention already relied on server-side.
function ProjectDetails() {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // A single project's detail is its own query — distinct from the
  // `['projects']` list (a different shape: one object, not an array) —
  // but keyed by `id` so navigating between two projects' detail pages
  // fetches/caches each independently, and a slow response for a project
  // you've since navigated away from can never land on the wrong one.
  const {
    data: project,
    isLoading: isLoadingProject,
    isFetching: isFetchingProject,
    error: projectError,
    refetch: loadProject,
  } = useQuery({
    queryKey: ['projects', 'detail', id],
    queryFn: ({ signal }) => fetchProject(id, { signal }),
  })
  // Same instant-swap-to-loading behavior on Retry as Projects and the
  // Dashboard: `error` (and therefore `notFound`) stays set for the
  // duration of a retry — only `isFetching` flips true — so this covers
  // that in-flight window instead of leaving the old status message up.
  const isShowingProjectLoadingState = isLoadingProject || (Boolean(projectError) && isFetchingProject)
  const notFound = !isShowingProjectLoadingState && projectError?.status === 404
  const error = !isShowingProjectLoadingState && projectError && !notFound ? projectError.message : null

  const [isFormOpen, setIsFormOpen] = useState(false)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState(null)

  // Cache sync lives in each mutation's own `onSuccess`/`onError`, mirroring
  // Projects.jsx exactly — a failed mutation never writes to the shared
  // cache, so it can't corrupt what that page shows.
  const updateProjectMutation = useMutation({
    mutationFn: (fields) => updateProjectRequest(project.id, fields),
    onSuccess: (updated) => {
      queryClient.setQueryData(['projects', 'detail', id], updated)
      queryClient.setQueryData(PROJECTS_LIST_KEY, (prev) =>
        (prev ?? []).map((p) => (p.id === updated.id ? updated : p)),
      )
    },
  })

  const deleteProjectMutation = useMutation({
    mutationFn: () => deleteProjectRequest(project.id),
    onSuccess: () => {
      // Not clearing the `['projects', 'detail', id]` entry here — doing so
      // makes `project` (and therefore this render) `undefined` before
      // `navigate('/projects')` below has unmounted the page, which the
      // still-open delete-confirm dialog depends on. It's stale but
      // harmless — nothing reads it once we've navigated away, and
      // TanStack garbage-collects unused queries on its own.
      queryClient.setQueryData(PROJECTS_LIST_KEY, (prev) => (prev ?? []).filter((p) => p.id !== project.id))
    },
  })

  async function handleSubmitEdit(fields) {
    await updateProjectMutation.mutateAsync(fields)
    setIsFormOpen(false)
  }

  function handleCancelDelete() {
    if (isDeleting) return
    setIsDeleteOpen(false)
    setDeleteError(null)
  }

  async function handleConfirmDelete() {
    setIsDeleting(true)
    setDeleteError(null)
    try {
      await deleteProjectMutation.mutateAsync()
      navigate('/projects')
    } catch (err) {
      setDeleteError(err.message)
      setIsDeleting(false)
    }
  }

  return (
    <div className="project-details-page">
      <div className="project-details-container">
        <Link to="/projects" className="project-details-back">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Back to Projects
        </Link>

        {isShowingProjectLoadingState ? (
          <p className="project-details-status-message">Loading project...</p>
        ) : notFound ? (
          <div className="project-details-status-message">
            <h2>Project not found</h2>
            <p>This project doesn&apos;t exist, or you don&apos;t have access to it.</p>
            <Button to="/projects" variant="secondary">
              Back to Projects
            </Button>
          </div>
        ) : error ? (
          <div className="project-details-status-message">
            <p>{error}</p>
            <Button variant="secondary" onClick={() => loadProject()}>
              Retry
            </Button>
          </div>
        ) : (
          <div className="project-details-card">
            <div className="project-details-header">
              <div>
                <h1>{project.name}</h1>
                <div className={`project-details-status project-details-status-${project.status}`}>
                  <span className="status-dot" />
                  {STATUS_LABELS[project.status]}
                </div>
              </div>
              <div className="project-details-actions">
                <Button variant="secondary" onClick={() => setIsFormOpen(true)}>
                  Edit Project
                </Button>
                <Button variant="danger" onClick={() => setIsDeleteOpen(true)}>
                  Delete Project
                </Button>
              </div>
            </div>

            <p className="project-details-description">{project.description || 'No description provided.'}</p>

            <div className="project-details-meta">
              <div className="project-details-meta-item">
                <span className="project-details-meta-label">Project ID</span>
                <span className="project-details-meta-value">#{project.id}</span>
              </div>
              <div className="project-details-meta-item">
                <span className="project-details-meta-label">Created</span>
                <span className="project-details-meta-value">{formatDate(project.createdAt) ?? '—'}</span>
              </div>
              <div className="project-details-meta-item">
                <span className="project-details-meta-label">Last updated</span>
                <span className="project-details-meta-value">{formatDate(project.updatedAt) ?? '—'}</span>
              </div>
            </div>
          </div>
        )}

      </div>

      {isFormOpen && (
        <ProjectFormModal project={project} onClose={() => setIsFormOpen(false)} onSubmit={handleSubmitEdit} />
      )}

      {isDeleteOpen && (
        <ConfirmDialog
          title="Delete project"
          message={`Are you sure you want to delete "${project.name}"? This cannot be undone.`}
          confirmLabel="Delete"
          isSubmitting={isDeleting}
          error={deleteError}
          onConfirm={handleConfirmDelete}
          onCancel={handleCancelDelete}
        />
      )}
    </div>
  )
}

export default ProjectDetails
