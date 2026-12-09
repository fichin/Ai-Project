import Button from '../Button'
import Icon from '../icons/Icon'
import { STATUS_LABELS } from './projectsData'
import './ProjectCard.css'

function ProjectCard({ project, onEdit, onDelete }) {
  return (
    <div className="project-card">
      <div className="project-card-header">
        <h3>{project.name}</h3>
        <div className={`project-status project-status-${project.status}`}>
          <span className="status-dot" />
          {STATUS_LABELS[project.status]}
        </div>
      </div>

      <p>{project.description || 'No description provided.'}</p>

      <div className="project-meta">
        <span className="project-meta-item">
          <Icon name="clock" size={14} />
          {project.lastUpdated}
        </span>
      </div>

      <div className="project-card-actions">
        <Button to={`/projects/${project.id}`} variant="secondary">
          Open Project
        </Button>
        <div className="project-card-icon-actions">
          <button
            type="button"
            className="project-card-icon-btn"
            aria-label={`Edit ${project.name}`}
            title="Edit project"
            onClick={() => onEdit(project)}
          >
            <Icon name="edit" size={15} />
          </button>
          <button
            type="button"
            className="project-card-icon-btn project-card-icon-btn-danger"
            aria-label={`Delete ${project.name}`}
            title="Delete project"
            onClick={() => onDelete(project)}
          >
            <Icon name="trash" size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}

export default ProjectCard
