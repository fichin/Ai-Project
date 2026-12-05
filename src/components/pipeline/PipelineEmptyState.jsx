import Icon from '../icons/Icon'
import './PipelineEmptyState.css'

// No applications at all (a filter that matches nothing gets its own message
// in a later step).
function PipelineEmptyState() {
  return (
    <div className="pipeline-empty">
      <div className="pipeline-empty-icon" aria-hidden="true">
        <Icon name="pipeline" size={22} />
      </div>
      <h2>Your pipeline is empty</h2>
      <p>Save a job you like, and it starts here. Move it along as you apply, interview and hear back.</p>
    </div>
  )
}

export default PipelineEmptyState
