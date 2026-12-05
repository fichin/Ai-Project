import { describe, expect, it, vi } from 'vitest'
import {
  MOUSE_ACTIVATION,
  TOUCH_ACTIVATION,
  columnKeyboardCoordinates,
  dragAnnouncements,
  neighbourColumn,
  statusAfterDrop,
} from './pipelineDnd'

const application = { id: 1, status: 'applied', jobPosting: { company: 'Northwind Labs' } }
const active = { id: 1, data: { current: { application } } }

describe('neighbourColumn', () => {
  it('steps one column left or right', () => {
    expect(neighbourColumn('applied', 'right')).toBe('interviewing')
    expect(neighbourColumn('applied', 'left')).toBe('saved')
  })

  it('stops at both ends of the board', () => {
    expect(neighbourColumn('saved', 'left')).toBe('saved')
    expect(neighbourColumn('withdrawn', 'right')).toBe('withdrawn')
  })
})

describe('statusAfterDrop', () => {
  it('is the column it was dropped on', () => {
    expect(statusAfterDrop({ active, over: { id: 'offer' } })).toBe('offer')
  })

  it('is null when dropped back in its own column, or outside the board', () => {
    expect(statusAfterDrop({ active, over: { id: 'applied' } })).toBeNull()
    expect(statusAfterDrop({ active, over: null })).toBeNull()
    expect(statusAfterDrop({ active, over: { id: 'somewhere-else' } })).toBeNull()
  })
})

describe('columnKeyboardCoordinates', () => {
  const rects = new Map([
    ['applied', { left: 300, top: 0, width: 280, height: 600 }],
    ['interviewing', { left: 600, top: 0, width: 280, height: 600 }],
  ])
  const context = { active, over: { id: 'applied' }, droppableRects: rects }

  it('jumps to a spot inside the next column, and stops the page scrolling', () => {
    const event = { code: 'ArrowRight', preventDefault: vi.fn() }
    expect(columnKeyboardCoordinates(event, { context })).toEqual({ x: 612, y: 48 })
    expect(event.preventDefault).toHaveBeenCalled()
  })

  it('leaves every other key to dnd-kit (Space, Escape, up and down)', () => {
    for (const code of ['Space', 'Escape', 'ArrowUp', 'ArrowDown']) {
      const event = { code, preventDefault: vi.fn() }
      expect(columnKeyboardCoordinates(event, { context })).toBeUndefined()
      expect(event.preventDefault).not.toHaveBeenCalled()
    }
  })
})

describe('what a screen reader hears', () => {
  it('when a card is picked up, with how to move it', () => {
    expect(dragAnnouncements.onDragStart({ active })).toBe(
      'Picked up Northwind Labs, in Applied. Use the left and right arrow keys to choose a column, Space to drop, Escape to cancel.',
    )
  })

  it('while it moves over a column, and when it is dropped or cancelled', () => {
    expect(dragAnnouncements.onDragOver({ active, over: { id: 'offer' } })).toBe('Northwind Labs is over Offer.')
    expect(dragAnnouncements.onDragEnd({ active, over: { id: 'offer' } })).toBe('Northwind Labs moved to Offer.')
    expect(dragAnnouncements.onDragEnd({ active, over: { id: 'applied' } })).toBe(
      'Northwind Labs was dropped where it was, in Applied.',
    )
    expect(dragAnnouncements.onDragCancel({ active })).toBe('Cancelled. Northwind Labs stays in Applied.')
  })
})

// A real drag can't happen in jsdom, so these pin the settings that decide
// when a press becomes a drag.
describe('when a press becomes a drag', () => {
  it('mouse: only after it moves a few pixels, so clicks inside a card still work', () => {
    expect(MOUSE_ACTIVATION.distance).toBeGreaterThanOrEqual(5)
  })

  // On a phone the board scrolls sideways under the finger. A finger that
  // lands on a card and swipes must scroll; only pressing and holding drags.
  it('touch: only after pressing and holding, so a swipe still scrolls the board', () => {
    expect(TOUCH_ACTIVATION?.delay).toBeGreaterThanOrEqual(200)
    expect(TOUCH_ACTIVATION.delay).toBeLessThanOrEqual(500)
    expect(TOUCH_ACTIVATION.tolerance).toBeGreaterThan(0)
  })
})
