import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import Button from '../components/Button'
import RecentHelperRuns from '../components/dashboard/RecentHelperRuns'
import { RECENT_HELPER_RUNS_QUERY_KEY, fetchRecentHelperRuns } from '../components/helpers/helpersApi'
import './AiHelpersPage.css'

const HELPERS = [
  {
    kind: 'cv_tailor',
    name: 'CV tailor',
    does: 'Rewrites up to six of your CV bullets for one job ad, each aimed at a skill the ad asks for.',
    honest: 'Each bullet quotes the CV lines it is based on, and any number in it must come from those quotes.',
  },
  {
    kind: 'cover_letter',
    name: 'Cover letter writer',
    does: 'Drafts the body of a cover letter for the job, in three or four short paragraphs.',
    honest: 'Each paragraph quotes the CV lines it is based on, so nothing in it is new to your CV.',
  },
  {
    kind: 'interview_coach',
    name: 'Interview coach',
    does: 'Lists the questions an interviewer for this job is likely to ask, with points for your answers.',
    honest: 'Each question quotes the job ad, each answer point quotes your CV, and what your CV doesn’t show is listed to prepare honestly.',
  },
]

// What used to be "Agents" (same URL, /agents): the three AI helpers
// explained, today's usage, and the user's recent runs across applications.
// The helpers themselves run on each application's page.
function AiHelpersPage() {
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: RECENT_HELPER_RUNS_QUERY_KEY,
    queryFn: ({ signal }) => fetchRecentHelperRuns({ signal }),
  })
  const isShowingError = Boolean(error) && !isFetching

  return (
    <div className="ai-helpers-page">
      <div className="ai-helpers-page-container">
        <header className="ai-helpers-page-header">
          <h1 className="page-title">AI helpers</h1>
          <p className="page-subtitle">
            Three helpers that work from one job ad and your CV. Every line they write quotes where it comes from, so you
            can check it before you use it.
          </p>
        </header>

        <section className="ai-helpers-page-section" aria-labelledby="ai-helpers-what">
          <h2 id="ai-helpers-what" className="ai-helpers-page-section-title">
            What they do
          </h2>
          <ul className="ai-helpers-page-cards">
            {HELPERS.map((helper) => (
              <li key={helper.kind} className="ai-helpers-page-card">
                <h3>{helper.name}</h3>
                <p>{helper.does}</p>
                <p className="ai-helpers-page-honest">{helper.honest}</p>
              </li>
            ))}
          </ul>
          <p className="ai-helpers-page-how">
            To use one, open an application with its job ad saved and choose a helper in its AI helpers card.{' '}
            <Link to="/pipeline">Open your applications</Link>
          </p>
        </section>

        {isShowingError ? (
          <div className="ai-helpers-page-error" role="alert">
            <p>{error.message}</p>
            <Button variant="secondary" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <>
            <p className="ai-helpers-page-usage">
              {data ? `You've used ${data.usedToday} of your ${data.dailyCap} AI helper runs today.` : ' '}
            </p>
            <RecentHelperRuns
              runs={data?.runs}
              isLoading={isLoading || (Boolean(error) && isFetching)}
              title="Your recent runs"
              showAllLink={false}
            />
          </>
        )}
      </div>
    </div>
  )
}

export default AiHelpersPage
