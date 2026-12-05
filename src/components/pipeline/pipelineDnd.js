// The drag-and-drop rules, kept apart from dnd-kit and the DOM so they can be
// tested without a layout (jsdom measures every element as 0×0).
import { PIPELINE_STATUSES } from './pipelineStatuses'

const COLUMN_IDS = PIPELINE_STATUSES.map((status) => status.id)

// When a press becomes a drag. Mouse: after a few pixels, so clicking
// "Move to…" or the job link inside a card still works.
export const MOUSE_ACTIVATION = { distance: 6 }
// Touch: only after pressing and holding. On a phone the board scrolls
// sideways under the finger, so a quick swipe must scroll, not drag. The
// tolerance lets a slightly shaky finger still count as holding still.
export const TOUCH_ACTIVATION = { delay: 250, tolerance: 5 }

function labelOf(statusId) {
  return PIPELINE_STATUSES.find((status) => status.id === statusId)?.label ?? statusId
}

// The column one step left or right, stopping at the ends.
export function neighbourColumn(columnId, direction) {
  const index = COLUMN_IDS.indexOf(columnId)
  const next = Math.min(COLUMN_IDS.length - 1, Math.max(0, index + (direction === 'right' ? 1 : -1)))
  return COLUMN_IDS[next]
}

// The new status after a drop, or null when nothing should change (dropped
// outside the board, or back in its own column).
export function statusAfterDrop({ active, over }) {
  const application = active?.data.current?.application
  if (!application || !over || !COLUMN_IDS.includes(over.id)) return null
  return over.id === application.status ? null : over.id
}

// Keyboard dragging: left and right jump a whole column instead of moving a
// few pixels (dnd-kit's default). Returns where to put the dragged card: a
// spot inside the target column, from the measured column rectangles.
export function columnKeyboardCoordinates(event, { context }) {
  const direction = { ArrowRight: 'right', ArrowLeft: 'left' }[event.code]
  if (!direction) return undefined
  event.preventDefault()

  const current = context.over?.id ?? context.active?.data.current?.application.status
  const rect = context.droppableRects.get(neighbourColumn(current, direction))
  if (!rect) return undefined
  return { x: rect.left + 12, y: rect.top + 48 }
}

const companyOf = (active) => active?.data.current?.application.jobPosting.company ?? 'The card'

// What a screen reader hears while dragging (dnd-kit reads these out in its
// own live region).
export const dragAnnouncements = {
  onDragStart({ active }) {
    const { status } = active.data.current.application
    return `Picked up ${companyOf(active)}, in ${labelOf(status)}. Use the left and right arrow keys to choose a column, Space to drop, Escape to cancel.`
  },
  onDragOver({ active, over }) {
    return over ? `${companyOf(active)} is over ${labelOf(over.id)}.` : `${companyOf(active)} is not over a column.`
  },
  onDragEnd({ active, over }) {
    const status = statusAfterDrop({ active, over })
    if (status) return `${companyOf(active)} moved to ${labelOf(status)}.`
    return `${companyOf(active)} was dropped where it was, in ${labelOf(active.data.current.application.status)}.`
  },
  onDragCancel({ active }) {
    return `Cancelled. ${companyOf(active)} stays in ${labelOf(active.data.current.application.status)}.`
  },
}

export const dragInstructions = {
  draggable:
    'To move this card, press Space to pick it up, the left and right arrow keys to choose a column, and Space again to drop it. Escape cancels. You can also use the "Move to…" button.',
}
