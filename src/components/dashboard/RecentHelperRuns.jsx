import { useId } from 'react'
import { Link } from 'react-router-dom'
import { HELPER_INFO } from '../helpers/helperInfo'
import './RecentHelperRuns.css'

const STATUS_LABELS = { succeeded: 'Done', failed: "Didn't finish" }

// The newest AI helper runs across all applications, each opening the
// application where its draft is. On the dashboard and the AI helpers page.
function RecentHelperRuns({ runs, isLoading, title = 'Recent AI helper runs', showAllLink = true }) {
  const headingId = useId()
  return (
    <section className="recent-runs" aria-labelledby={headingId}>
      <div className="recent-runs-header">
        <h2 id={headingId}>{title}</h2>
        {showAllLink && (
          <Link to="/agents" className="recent-runs-link">
            All AI helpers
          </Link>
        )}
      </div>

      {isLoading ? (
        <div className="recent-runs-list">
          {['a', 'b', 'c'].map((key) => (
            <div key={key} className="recent-runs-skeleton" />
          ))}
        </div>
      ) : !runs || runs.length === 0 ? (
        <div className="recent-runs-empty">
          <p>No AI helper runs yet.</p>
          <Link to="/pipeline" className="recent-runs-empty-link">
            Open an application
          </Link>
        </div>
      ) : (
        <ul className="recent-runs-list">
          {runs.map((run) => (
            <li key={run.id}>
              <Link to={`/pipeline/${run.applicationId}`} className="recent-runs-row">
                <span className={`recent-runs-dot recent-runs-dot-${run.status}`} aria-hidden="true" />
                <span className="recent-runs-info">
                  <span className="recent-runs-name">{HELPER_INFO[run.helper]?.title ?? run.helper}</span>
                  <span className="recent-runs-meta">
                    {run.title} at {run.company} &middot; {run.relativeTime}
                  </span>
                </span>
                <span className={`recent-runs-status recent-runs-status-${run.status}`}>{STATUS_LABELS[run.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default RecentHelperRuns
