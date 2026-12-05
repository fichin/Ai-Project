import { formatDate } from '../../lib/formatDate'
import MoveMenu from './MoveMenu'
import './ApplicationCard.css'

const SENIORITY_LABELS = { intern: 'Intern', junior: 'Junior', mid: 'Mid-level', senior: 'Senior', lead: 'Lead' }

function ApplicationCard({ application, onMove }) {
  const { jobPosting, nextActionAt } = application
  const details = [jobPosting.location, SENIORITY_LABELS[jobPosting.seniority]].filter(Boolean).join(' · ')
  const nextAction = formatDate(nextActionAt, { weekday: 'short', day: 'numeric', month: 'short' })

  return (
    <article className="application-card">
      <h3 className="application-card-company">{jobPosting.company}</h3>
      <p className="application-card-title">{jobPosting.title}</p>
      {details && <p className="application-card-details">{details}</p>}
      {nextAction && (
        <p className="application-card-next">
          <span className="application-card-next-label">Next:</span> {nextAction}
        </p>
      )}
      {jobPosting.url && (
        <a className="application-card-link" href={jobPosting.url} target="_blank" rel="noopener noreferrer">
          {/* The space sits outside the span: a leading space inside it can
              be dropped from the name, giving "View job adfor". */}
          View job ad{' '}
          <span className="sr-only">
            for {jobPosting.title} at {jobPosting.company} (opens in a new tab)
          </span>
        </a>
      )}
      <MoveMenu application={application} onMove={onMove} />
    </article>
  )
}

export default ApplicationCard
