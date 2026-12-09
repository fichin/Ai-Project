import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Button from '../Button'
import HelperResult from './HelperResult'
import { HELPER_INFO, HELPER_KINDS } from './helperInfo'
import { fetchHelperRuns, helperRunsQueryKey, startHelperRunRequest } from './helpersApi'
import { DOCUMENTS_QUERY_KEY, fetchDocuments } from '../cv/cvApi'
import { cvName } from '../cv/cvName'
import './AiHelpers.css'

// The CV tailor, the cover letter writer and the interview coach for this
// application: choose a CV, run a helper, read each result next to the lines
// it is based on.
function AiHelpers({ application }) {
  const id = useId()
  const queryClient = useQueryClient()
  const hasJobAd = (application.jobPosting.rawText ?? '').trim() !== ''

  const documentsQuery = useQuery({ queryKey: DOCUMENTS_QUERY_KEY, queryFn: ({ signal }) => fetchDocuments({ signal }) })
  const runsQuery = useQuery({
    queryKey: helperRunsQueryKey(application.id),
    queryFn: ({ signal }) => fetchHelperRuns(application.id, { signal }),
  })
  const documents = documentsQuery.data ?? []
  const runs = runsQuery.data ?? []

  const [chosenCvId, setChosenCvId] = useState(null)
  const cvId = documents.some((d) => d.id === chosenCvId) ? chosenCvId : (documents[0]?.id ?? null)

  const start = useMutation({
    mutationFn: (helper) => startHelperRunRequest(application.id, helper, cvId),
    onSuccess: (run) => {
      queryClient.setQueryData(helperRunsQueryKey(application.id), (list) => [run, ...(list ?? [])])
    },
  })

  const isLoading = documentsQuery.isLoading || runsQuery.isLoading
  const loadError = documentsQuery.error ?? runsQuery.error

  return (
    <section className="details-card" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`} className="details-card-title">
        AI helpers
      </h2>
      <p className="details-muted">
        Drafts based only on your CV and this job ad: every line shows the text it comes from. Read and edit them before you use them.
      </p>

      {isLoading ? (
        <p className="details-muted">Loading your CVs and drafts...</p>
      ) : loadError ? (
        <div role="alert">
          <p>{loadError.message}</p>
          <Button
            variant="secondary"
            onClick={() => {
              documentsQuery.refetch()
              runsQuery.refetch()
            }}
          >
            Retry
          </Button>
        </div>
      ) : documents.length === 0 ? (
        <p className="details-muted">
          No CV to draft from yet. <Link to="/cv">Add a CV on My CV</Link>, then come back for drafts.
        </p>
      ) : (
        <>
          <div className="fit-check-controls">
            <div className="fit-check-field">
              <label htmlFor={`${id}-cv`} className="details-label">
                CV to use
              </label>
              <select
                id={`${id}-cv`}
                className="fit-check-select"
                value={cvId ?? ''}
                onChange={(event) => setChosenCvId(Number(event.target.value))}
                disabled={start.isPending}
              >
                {documents.map((document) => (
                  <option key={document.id} value={document.id}>
                    {cvName(document)}
                  </option>
                ))}
              </select>
            </div>
            <div className="ai-helpers-actions">
              {HELPER_KINDS.map((helper) => (
                <Button
                  key={helper}
                  variant="primary"
                  onClick={() => start.mutate(helper)}
                  disabled={!hasJobAd || start.isPending}
                >
                  {HELPER_INFO[helper].action}
                </Button>
              ))}
            </div>
          </div>
          {!hasJobAd && <p className="details-muted">Save the job ad text above first: the drafts are written for it.</p>}
        </>
      )}

      <p className="details-muted" aria-live="polite">
        {start.isPending ? HELPER_INFO[start.variables].pending : ''}
      </p>
      {start.error && (
        <p className="details-error" role="alert">
          {start.error.message}
        </p>
      )}

      {!isLoading &&
        !loadError &&
        HELPER_KINDS.map((helper) => {
          const ofHelper = runs.filter((run) => run.helper === helper)
          const latest = ofHelper[0]
          // Newest first, so the first succeeded run is the latest good draft.
          const lastGood = ofHelper.find((run) => run.status === 'succeeded')
          // A run that just failed is announced; one found on loading the page is not.
          const justFailed = start.data?.status === 'failed' && start.data.id === latest?.id
          return (
            <div key={helper} className="ai-helpers-slot">
              {latest?.status === 'failed' &&
                (justFailed ? (
                  <p className="details-error" role="alert">
                    {latest.error}
                  </p>
                ) : (
                  <p className="details-muted">
                    {HELPER_INFO[helper].lastFailed} didn&apos;t finish: {latest.error}
                  </p>
                ))}
              {lastGood ? (
                <HelperResult run={lastGood} />
              ) : (
                !(start.isPending && start.variables === helper) && <p className="details-muted">{HELPER_INFO[helper].empty}</p>
              )}
            </div>
          )
        })}
    </section>
  )
}

export default AiHelpers
