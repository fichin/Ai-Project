import Button from '../Button'
import Icon from '../icons/Icon'
import './PipelineEmptyState.css'

// No applications at all (a filter that matches nothing has its own message,
// see PipelineNoMatches).
function PipelineEmptyState({ onAdd }) {
  return (
    <div className="pipeline-empty">
      <div className="pipeline-empty-icon" aria-hidden="true">
        <Icon name="pipeline" size={22} />
      </div>
      <h2>Your pipeline is empty</h2>
      <p>Save a job you like, and it starts here. Move it along as you apply, interview and hear back.</p>
      <Button variant="primary" onClick={onAdd}>
        Add your first application
      </Button>
    </div>
  )
}

export default PipelineEmptyState
