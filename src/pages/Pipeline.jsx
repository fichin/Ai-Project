import { useQuery } from '@tanstack/react-query'
import Button from '../components/Button'
import Footer from '../components/Footer'
import PipelineBoard from '../components/pipeline/PipelineBoard'
import PipelineEmptyState from '../components/pipeline/PipelineEmptyState'
import { APPLICATIONS_QUERY_KEY, fetchApplications } from '../components/pipeline/applicationsApi'
import './Pipeline.css'

function Pipeline() {
  const { data: applications = [], isLoading, isFetching, error, refetch } = useQuery({
    queryKey: APPLICATIONS_QUERY_KEY,
    queryFn: ({ signal }) => fetchApplications({ signal }),
  })
  // Same as Projects: during a manual retry `error` stays set and only
  // isFetching flips, so show the loading message for that too.
  const isShowingLoadingState = isLoading || (Boolean(error) && isFetching)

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
          <PipelineBoard applications={applications} />
        )}
      </div>

      <Footer />
    </div>
  )
}

export default Pipeline
