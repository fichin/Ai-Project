import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Button from '../components/Button'
import Footer from '../components/Footer'
import PipelineBoard from '../components/pipeline/PipelineBoard'
import PipelineEmptyState from '../components/pipeline/PipelineEmptyState'
import { APPLICATIONS_QUERY_KEY, fetchApplications } from '../components/pipeline/applicationsApi'
import { useMoveApplication } from '../components/pipeline/useMoveApplication'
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

  return (
    <div className="pipeline-page">
      <div className="pipeline-container">
        <div className="pipeline-header">
          <h1 className="page-title">Pipeline</h1>
          <p className="page-subtitle">Every job you're going for, from saved to signed.</p>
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
          <PipelineEmptyState />
        ) : (
          <PipelineBoard applications={applications} onMove={handleMove} />
        )}
      </div>

      <Footer />
    </div>
  )
}

export default Pipeline
