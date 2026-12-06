import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Button from '../components/Button'
import Footer from '../components/Footer'
import JobAdEditor from '../components/analysis/JobAdEditor'
import FitCheck from '../components/analysis/FitCheck'
import { analysesQueryKey } from '../components/analysis/analysisApi'
import { fetchApplication, updateJobPostingRequest } from '../components/pipeline/applicationsApi'
import { PIPELINE_STATUSES } from '../components/pipeline/pipelineStatuses'
import { useToast } from '../components/toast/useToast'
import './ApplicationDetails.css'

const statusLabel = (status) => PIPELINE_STATUSES.find((s) => s.id === status)?.label ?? status

// One application: its job ad text and the CV fit check (PR 12). Notes,
// dates and the history come later.
function ApplicationDetails() {
  const { id } = useParams()
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const detailKey = ['applications', 'detail', id]
  const { data: application, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: detailKey,
    queryFn: ({ signal }) => fetchApplication(id, { signal }),
  })
  const isShowingLoadingState = isLoading || (Boolean(error) && isFetching)

  const saveJobAd = useMutation({
    mutationFn: (rawText) => updateJobPostingRequest(application.jobPosting.id, { rawText }),
    onSuccess: (posting) => {
      queryClient.setQueryData(detailKey, (current) => current && { ...current, jobPosting: { ...current.jobPosting, ...posting } })
      // The server decides whether a report is out of date: ask again.
      queryClient.invalidateQueries({ queryKey: analysesQueryKey(application.id) })
      showToast({ tone: 'success', message: 'Saved the job ad.' })
    },
  })

  return (
    <div className="details-page">
      <div className="details-container">
        <Link to="/pipeline" className="details-back">
          ← Back to pipeline
        </Link>

        {isShowingLoadingState ? (
          <p className="details-muted">Loading the application...</p>
        ) : error?.status === 404 ? (
          <div className="details-header">
            <h1 className="page-title">Application not found</h1>
            <p className="page-subtitle">It may have been deleted.</p>
          </div>
        ) : error ? (
          <div role="alert">
            <p>{error.message}</p>
            <Button variant="secondary" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <>
            <div className="details-header">
              <h1 className="page-title">{application.jobPosting.company}</h1>
              <p className="page-subtitle">
                {application.jobPosting.title} · {statusLabel(application.status)}
              </p>
            </div>
            <JobAdEditor application={application} onSave={(rawText) => saveJobAd.mutateAsync(rawText)} />
            <FitCheck application={application} />
          </>
        )}
      </div>
      <Footer />
    </div>
  )
}

export default ApplicationDetails
