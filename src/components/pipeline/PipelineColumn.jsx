import ApplicationCard from './ApplicationCard'

// A section with a heading, so a screen reader can jump between columns by
// heading and hears the count with the name.
function PipelineColumn({ status, applications, onMove }) {
  const headingId = `pipeline-column-${status.id}`
  return (
    <section className="pipeline-column" aria-labelledby={headingId}>
      <h2 className="pipeline-column-heading" id={headingId}>
        {status.label} <span className="pipeline-column-count">{applications.length}</span>
      </h2>
      {applications.length === 0 ? (
        <p className="pipeline-column-empty">Nothing here yet</p>
      ) : (
        <ul className="pipeline-column-list">
          {applications.map((application) => (
            <li key={application.id}>
              <ApplicationCard application={application} onMove={onMove} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default PipelineColumn
