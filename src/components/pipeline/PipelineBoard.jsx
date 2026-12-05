import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import PipelineColumn from './PipelineColumn'
import { CardPreview } from './ApplicationCard'
import { PIPELINE_STATUSES, groupByStatus } from './pipelineStatuses'
import {
  MOUSE_ACTIVATION,
  TOUCH_ACTIVATION,
  columnKeyboardCoordinates,
  dragAnnouncements,
  dragInstructions,
  statusAfterDrop,
} from './pipelineDnd'
import './PipelineBoard.css'

// The pointer decides when there is one; a keyboard drag has none, so fall
// back to whichever column the card's rectangle overlaps.
function collisionDetection(args) {
  const hits = pointerWithin(args)
  return hits.length > 0 ? hits : rectIntersection(args)
}

function PipelineBoard({ applications, onMove, onDelete }) {
  const [dragged, setDragged] = useState(null)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: MOUSE_ACTIVATION }),
    useSensor(TouchSensor, { activationConstraint: TOUCH_ACTIVATION }),
    useSensor(KeyboardSensor, { coordinateGetter: columnKeyboardCoordinates }),
  )
  const groups = groupByStatus(applications)

  function handleDragEnd(event) {
    setDragged(null)
    const status = statusAfterDrop(event)
    if (!status) return
    // Only a keyboard drag puts focus back on the card afterwards.
    const byKeyboard = event.activatorEvent instanceof KeyboardEvent
    onMove(event.active.data.current.application, status, { focus: byKeyboard ? 'drag' : null })
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      accessibility={{ announcements: dragAnnouncements, screenReaderInstructions: dragInstructions }}
      onDragStart={({ active }) => setDragged(active.data.current.application)}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setDragged(null)}
    >
      <div className="pipeline-board">
        {PIPELINE_STATUSES.map((status) => (
          <PipelineColumn
            key={status.id}
            status={status}
            applications={groups[status.id]}
            onMove={onMove}
            onDelete={onDelete}
          />
        ))}
      </div>
      {/* Drawn above the page, so the board's sideways scrolling can't clip it. */}
      <DragOverlay>{dragged ? <CardPreview application={dragged} /> : null}</DragOverlay>
    </DndContext>
  )
}

export default PipelineBoard
