import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Button from '../components/Button'
import Footer from '../components/Footer'
import ConfirmDialog from '../components/ConfirmDialog'
import AddApplicationModal from '../components/pipeline/AddApplicationModal'
import PipelineBoard from '../components/pipeline/PipelineBoard'
import PipelineEmptyState from '../components/pipeline/PipelineEmptyState'
import PipelineNoMatches from '../components/pipeline/PipelineNoMatches'
import PipelineToolbar from '../components/pipeline/PipelineToolbar'
import { filterApplications } from '../components/pipeline/pipelineFilters'
import { useDebounce } from '../hooks/useDebounce'
import { APPLICATIONS_QUERY_KEY, fetchApplications } from '../components/pipeline/applicationsApi'
import { useMoveApplication } from '../components/pipeline/useMoveApplication'
import { useCreateApplication, useDeleteApplication } from '../components/pipeline/useApplicationMutations'
import { useDeleteConfirmation } from '../hooks/useDeleteConfirmation'
import './Pipeline.css'

function Pipeline() {
  const { data: applications = [], isLoading, isFetching, error, refetch } = useQuery({
    queryKey: APPLICATIONS_QUERY_KEY,
    queryFn: ({ signal }) => fetchApplications({ signal }),
  })
  // Same as Projects: during a manual retry `error` stays set and only
  // isFetching flips, so show the loading message for that too.
  const isShowingLoadingState = isLoading || (Boolean(error) && isFetching)
  const moveMutation = useMoveApplication()
  const createMutation = useCreateApplication()
  const deleteMutation = useDeleteApplication()
  const [isAddOpen, setIsAddOpen] = useState(false)

  // The input updates at once; the board waits until typing pauses.
  const [search, setSearch] = useState('')
  const [seniority, setSeniority] = useState('all')
  const debouncedSearch = useDebounce(search, 300)
  const visibleApplications = useMemo(
    () => filterApplications(applications, { search: debouncedSearch, seniority }),
    [applications, debouncedSearch, seniority],
  )
  const isFiltered = debouncedSearch.trim() !== '' || seniority !== 'all'
  const searchRef = useRef(null)

  // "Clear filters" disappears once clicked, so put focus in the search box
  // rather than letting it fall to <body>.
  function handleClearFilters() {
    setSearch('')
    setSeniority('all')
    searchRef.current?.focus()
  }

  // A moved card is rendered in another column, so the control that had
  // focus is gone and focus falls to <body>. Put it back on the same control
  // of that card ("Move to…" or the drag handle), after the move and after a
  // rollback, but only if focus really was lost: never pull it away from
  // somewhere the user has gone since. A mouse or touch drag asks for none.
  const [focusTarget, setFocusTarget] = useState(null)
  useEffect(() => {
    if (!focusTarget) return
    const active = document.activeElement
    if (active && active !== document.body) return
    if (focusTarget.kind === 'column') {
      document.getElementById(`pipeline-column-${focusTarget.id}`)?.focus()
      return
    }
    const attribute = focusTarget.kind === 'drag' ? 'data-drag-handle' : 'data-move-trigger'
    document.querySelector(`[${attribute}="${focusTarget.id}"]`)?.focus()
  }, [focusTarget, applications])

  function handleMove(application, status, { focus = 'move' } = {}) {
    const target = focus ? { id: application.id, kind: focus } : null
    setFocusTarget(target)
    moveMutation.mutate(
      { application, status },
      // A new object, so the effect runs again for the card that came back.
      { onError: () => setFocusTarget(target && { ...target }) },
    )
  }

  async function handleAdd(fields) {
    await createMutation.mutateAsync(fields)
    setIsAddOpen(false)
  }

  // After a delete the card (and the button that had focus) is gone: focus
  // goes to its column's heading, so a keyboard user stays in place.
  const {
    pendingItem: deletingApplication,
    isDeleting,
    error: deleteError,
    request: handleRequestDelete,
    cancel: handleCancelDelete,
    confirm: handleConfirmDelete,
  } = useDeleteConfirmation(
    (application) => deleteMutation.mutateAsync(application),
    (application) => setFocusTarget({ id: application.status, kind: 'column' }),
  )
  const hasLoaded = !isShowingLoadingState && !error

  return (
    <div className="pipeline-page">
      <div className="pipeline-container">
        <div className="pipeline-header">
          <div>
            <h1 className="page-title">Applications</h1>
            <p className="page-subtitle">Every job you're going for, from saved to signed.</p>
          </div>
          {hasLoaded && (
            <Button variant="primary" onClick={() => setIsAddOpen(true)}>
              + Add application
            </Button>
          )}
        </div>

        {isShowingLoadingState ? (
          <p className="pipeline-status-message">Loading applications...</p>
        ) : error ? (
          <div className="pipeline-status-message" role="alert">
            <p>{error.message}</p>
            <Button variant="secondary" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        ) : applications.length === 0 ? (
          <PipelineEmptyState onAdd={() => setIsAddOpen(true)} />
        ) : (
          <>
            <PipelineToolbar
              search={search}
              onSearchChange={setSearch}
              seniority={seniority}
              onSeniorityChange={setSeniority}
              shown={visibleApplications.length}
              total={applications.length}
              isFiltered={isFiltered}
              searchRef={searchRef}
            />
            {visibleApplications.length === 0 ? (
              <PipelineNoMatches onClearFilters={handleClearFilters} />
            ) : (
              <PipelineBoard applications={visibleApplications} onMove={handleMove} onDelete={handleRequestDelete} />
            )}
          </>
        )}
      </div>

      <Footer />

      {isAddOpen && <AddApplicationModal onClose={() => setIsAddOpen(false)} onSubmit={handleAdd} />}

      {deletingApplication && (
        <ConfirmDialog
          title="Delete application"
          message={`Delete ${deletingApplication.jobPosting.company} (${deletingApplication.jobPosting.title})? This removes the job, the application and its history. It can't be undone.`}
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

export default Pipeline
