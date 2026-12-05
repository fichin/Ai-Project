import PipelineColumn from './PipelineColumn'
import { PIPELINE_STATUSES, groupByStatus } from './pipelineStatuses'
import './PipelineBoard.css'

function PipelineBoard({ applications }) {
  const groups = groupByStatus(applications)
  return (
    <div className="pipeline-board">
      {PIPELINE_STATUSES.map((status) => (
        <PipelineColumn key={status.id} status={status} applications={groups[status.id]} />
      ))}
    </div>
  )
}

export default PipelineBoard
