import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Button from '../Button'
import FitReport from './FitReport'
import { analysesQueryKey, fetchAnalyses, startAnalysisRequest } from './analysisApi'
import { DOCUMENTS_QUERY_KEY, fetchDocuments } from '../cv/cvApi'
import { cvName } from '../cv/cvName'

// Choose a CV, check it against this application's job ad, see the report.
function FitCheck({ application }) {
  const id = useId()
  const queryClient = useQueryClient()
  const hasJobAd = (application.jobPosting.rawText ?? '').trim() !== ''

  const documentsQuery = useQuery({ queryKey: DOCUMENTS_QUERY_KEY, queryFn: ({ signal }) => fetchDocuments({ signal }) })
  const analysesQuery = useQuery({
    queryKey: analysesQueryKey(application.id),
    queryFn: ({ signal }) => fetchAnalyses(application.id, { signal }),
  })
  const documents = documentsQuery.data ?? []
  const analyses = analysesQuery.data ?? []

  const [chosenCvId, setChosenCvId] = useState(null)
  const cvId = documents.some((d) => d.id === chosenCvId) ? chosenCvId : (documents[0]?.id ?? null)

  const check = useMutation({
    mutationFn: () => startAnalysisRequest(application.id, cvId),
    onSuccess: (analysis) => {
      queryClient.setQueryData(analysesQueryKey(application.id), (list) => [analysis, ...(list ?? [])])
    },
  })

  const latest = analyses[0]
  const lastReport = analyses.find((a) => a.status === 'succeeded')
  // A check that just failed is announced; one found on loading the page is not.
  const justFailed = check.data?.status === 'failed' && check.data.id === latest?.id
  const isLoading = documentsQuery.isLoading || analysesQuery.isLoading
  const loadError = documentsQuery.error ?? analysesQuery.error

  return (
    <section className="details-card" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`} className="details-card-title">
        Fit with your CV
      </h2>

      {isLoading ? (
        <p className="details-muted">Loading your CVs and reports...</p>
      ) : loadError ? (
        <div role="alert">
          <p>{loadError.message}</p>
          <Button
            variant="secondary"
            onClick={() => {
              documentsQuery.refetch()
              analysesQuery.refetch()
            }}
          >
            Retry
          </Button>
        </div>
      ) : documents.length === 0 ? (
        <p className="details-muted">
          You have no CV yet. <Link to="/cv">Upload one on My CV</Link>, then come back to check your fit.
        </p>
      ) : (
        <>
          <div className="fit-check-controls">
            <div className="fit-check-field">
              <label htmlFor={`${id}-cv`} className="details-label">
                CV to compare
              </label>
              <select
                id={`${id}-cv`}
                className="fit-check-select"
                value={cvId ?? ''}
                onChange={(event) => setChosenCvId(Number(event.target.value))}
                disabled={check.isPending}
              >
                {documents.map((document) => (
                  <option key={document.id} value={document.id}>
                    {cvName(document)}
                  </option>
                ))}
              </select>
            </div>
            <Button variant="primary" onClick={() => check.mutate()} disabled={!hasJobAd || check.isPending}>
              {check.isPending ? 'Checking...' : 'Check my fit'}
            </Button>
          </div>
          {!hasJobAd && <p className="details-muted">Save the job ad text above first: it is what your CV is compared with.</p>}
        </>
      )}

      <p className="details-muted" aria-live="polite">
        {check.isPending ? 'Checking your fit. This can take up to 30 seconds.' : ''}
      </p>
      {check.error && (
        <p className="details-error" role="alert">
          {check.error.message}
        </p>
      )}
      {latest?.status === 'failed' &&
        (justFailed ? (
          <p className="details-error" role="alert">
            {latest.error}
          </p>
        ) : (
          <p className="details-muted">Your last check didn&apos;t finish: {latest.error}</p>
        ))}

      {lastReport ? (
        <FitReport analysis={lastReport} />
      ) : (
        !isLoading && !loadError && !check.isPending && <p className="details-muted">No report yet.</p>
      )}
    </section>
  )
}

export default FitCheck
