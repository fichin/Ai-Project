import { useEffect, useId, useRef, useState } from 'react'
import { PIPELINE_STATUSES } from './pipelineStatuses'
import './MoveMenu.css'

// A disclosure (a button that shows a list of buttons), not a <select>: on
// Windows, arrowing through a closed <select> fires a change on every key
// press, which would move the card once per arrow.
function MoveMenu({ application, onMove }) {
  const [isOpen, setIsOpen] = useState(false)
  const wrapperRef = useRef(null)
  const triggerRef = useRef(null)
  const listId = useId()
  const company = application.jobPosting.company
  const targets = PIPELINE_STATUSES.filter((status) => status.id !== application.status)

  // A click anywhere else closes it.
  useEffect(() => {
    if (!isOpen) return undefined
    function handlePointerDown(event) {
      if (!wrapperRef.current?.contains(event.target)) setIsOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [isOpen])

  function handleKeyDown(event) {
    if (event.key === 'Escape' && isOpen) {
      event.stopPropagation()
      setIsOpen(false)
      triggerRef.current?.focus()
    }
  }

  // Tabbing out of the list closes it too.
  function handleBlur(event) {
    if (!wrapperRef.current?.contains(event.relatedTarget)) setIsOpen(false)
  }

  return (
    <div className="move-menu" ref={wrapperRef} onKeyDown={handleKeyDown} onBlur={handleBlur}>
      <button
        ref={triggerRef}
        type="button"
        className="move-menu-trigger"
        aria-expanded={isOpen}
        aria-controls={listId}
        data-move-trigger={application.id}
        onClick={() => setIsOpen((open) => !open)}
      >
        {/* The visible words come first in the name (WCAG 2.5.3, label in
            name). The space sits outside the span so it isn't dropped. */}
        Move to…{' '}
        <span className="sr-only">({company})</span>
      </button>
      {isOpen && (
        <ul className="move-menu-list" id={listId} aria-label={`Move ${company} to`}>
          {targets.map((status) => (
            <li key={status.id}>
              <button
                type="button"
                className="move-menu-option"
                onClick={() => {
                  setIsOpen(false)
                  onMove(application, status.id)
                }}
              >
                {status.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default MoveMenu
