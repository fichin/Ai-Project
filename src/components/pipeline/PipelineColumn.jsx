import { useDroppable } from '@dnd-kit/core'
import ApplicationCard from './ApplicationCard'

// A section with a heading, so a screen reader can jump between columns by
// heading and hears the count with the name. The whole column is a drop target.
function PipelineColumn({ status, applications, onMove, onDelete }) {
  const headingId = `pipeline-column-${status.id}`
  const { setNodeRef, isOver } = useDroppable({ id: status.id })

  return (
    <section
      ref={setNodeRef}
      className={`pipeline-column ${isOver ? 'pipeline-column-over' : ''}`}
      aria-labelledby={headingId}
    >
      {/* tabIndex -1: focus can be put here after a delete, when the card
          that had focus is gone. It is not a Tab stop. */}
      <h2 className="pipeline-column-heading" id={headingId} tabIndex={-1}>
        {status.label} <span className="pipeline-column-count">{applications.length}</span>
      </h2>
      {applications.length === 0 ? (
        <p className="pipeline-column-empty">Nothing here yet</p>
      ) : (
        <ul className="pipeline-column-list">
          {applications.map((application) => (
            <li key={application.id}>
              <ApplicationCard application={application} onMove={onMove} onDelete={onDelete} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default PipelineColumn
