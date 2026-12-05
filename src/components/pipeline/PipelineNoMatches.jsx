import Button from '../Button'
import Icon from '../icons/Icon'
import './PipelineEmptyState.css'

// Applications exist, but the search or filter hides all of them.
function PipelineNoMatches({ onClearFilters }) {
  return (
    <div className="pipeline-empty">
      <div className="pipeline-empty-icon" aria-hidden="true">
        <Icon name="search" size={22} />
      </div>
      <h2>No applications match</h2>
      <p>Try another company or job title, or a different level.</p>
      <Button variant="secondary" onClick={onClearFilters}>
        Clear filters
      </Button>
    </div>
  )
}

export default PipelineNoMatches
