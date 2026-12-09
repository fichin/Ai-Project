import { useDraggable } from '@dnd-kit/core'
import { Link } from 'react-router-dom'
import { formatDate } from '../../lib/formatDate'
import Icon from '../icons/Icon'
import MoveMenu from './MoveMenu'
import './ApplicationCard.css'

const SENIORITY_LABELS = { intern: 'Intern', junior: 'Junior', mid: 'Mid-level', senior: 'Senior', lead: 'Lead' }

function CardDetails({ application }) {
  const { jobPosting, nextActionAt } = application
  const details = [jobPosting.location, SENIORITY_LABELS[jobPosting.seniority]].filter(Boolean).join(' · ')
  const nextAction = formatDate(nextActionAt, { weekday: 'short', day: 'numeric', month: 'short' })
  return (
    <>
      <h3 className="application-card-company">{jobPosting.company}</h3>
      <p className="application-card-title">{jobPosting.title}</p>
      {details && <p className="application-card-details">{details}</p>}
      {nextAction && (
        <p className="application-card-next">
          <span className="application-card-next-label">Next:</span> {nextAction}
        </p>
      )}
    </>
  )
}

// The copy that follows the pointer while dragging: no buttons or links, and
// hidden from screen readers (the announcements describe the drag instead).
export function CardPreview({ application }) {
  return (
    <div className="application-card application-card-preview" aria-hidden="true">
      <CardDetails application={application} />
    </div>
  )
}

function ApplicationCard({ application, onMove, onDelete }) {
  const { jobPosting } = application
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: application.id,
    data: { application },
  })
  // Mouse and touch can grab the whole card. The keyboard uses the handle
  // only: making the card itself a role="button" would wrap its other
  // buttons and link, which screen readers can't handle (nested interactive).
  const { onKeyDown, ...pointerListeners } = listeners ?? {}

  return (
    <article
      ref={setNodeRef}
      className={`application-card ${isDragging ? 'application-card-dragging' : ''}`}
      {...pointerListeners}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        className="application-card-handle"
        data-drag-handle={application.id}
        {...attributes}
        aria-label={`Drag ${jobPosting.company}`}
        onKeyDown={onKeyDown}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="9" cy="6" r="1.6" />
          <circle cx="15" cy="6" r="1.6" />
          <circle cx="9" cy="12" r="1.6" />
          <circle cx="15" cy="12" r="1.6" />
          <circle cx="9" cy="18" r="1.6" />
          <circle cx="15" cy="18" r="1.6" />
        </svg>
      </button>
      <CardDetails application={application} />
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
      <Link className="application-card-link" to={`/pipeline/${application.id}`}>
        Job ad and AI helpers{' '}
        <span className="sr-only">
          for {jobPosting.title} at {jobPosting.company}
        </span>
      </Link>
      <div className="application-card-actions">
        <MoveMenu application={application} onMove={onMove} />
        <button
          type="button"
          className="application-card-delete"
          aria-label={`Delete ${jobPosting.company}`}
          title="Delete"
          onClick={() => onDelete(application)}
        >
          <Icon name="trash" size={14} />
        </button>
      </div>
    </article>
  )
}

export default ApplicationCard
