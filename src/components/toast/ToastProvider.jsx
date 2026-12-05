import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../icons/Icon'
import { ToastContext } from './ToastContext'
import './Toast.css'

const MAX_TOASTS = 3
const DEFAULT_DURATION_MS = 6000

// Closes itself after `duration`, but not while the pointer is over it or
// focus is inside it: someone reading it, or reaching for its button, keeps
// it (WCAG 2.2.1). Leaving starts the full time again.
function ToastItem({ toast, onDismiss }) {
  const [isPaused, setIsPaused] = useState(false)

  useEffect(() => {
    if (isPaused) return undefined
    const timer = setTimeout(() => onDismiss(toast.id), toast.duration)
    return () => clearTimeout(timer)
  }, [isPaused, toast.id, toast.duration, onDismiss])

  return (
    <div
      className={`toast toast-${toast.tone}`}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
    >
      <p className="toast-message">{toast.message}</p>
      <button type="button" className="toast-dismiss" aria-label="Dismiss notification" onClick={() => onDismiss(toast.id)}>
        <Icon name="close" size={14} />
      </button>
    </div>
  )
}

// Toasts never take focus: the user keeps typing or dragging where they were.
// Errors go in role="alert" (read out at once); everything else in a polite
// role="status" region (read out when the screen reader is free).
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const nextId = useRef(0)

  const dismissToast = useCallback((id) => {
    setToasts((list) => list.filter((toast) => toast.id !== id))
  }, [])

  const showToast = useCallback(({ message, tone = 'info', duration = DEFAULT_DURATION_MS }) => {
    nextId.current += 1
    const id = nextId.current
    // Oldest first out, so a burst of failures can't cover the page.
    setToasts((list) => [...list, { id, message, tone, duration }].slice(-MAX_TOASTS))
    return id
  }, [])

  const value = useMemo(() => ({ showToast, dismissToast }), [showToast, dismissToast])
  const polite = toasts.filter((toast) => toast.tone !== 'error')
  const urgent = toasts.filter((toast) => toast.tone === 'error')

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Both regions are always in the page, empty at first: a screen reader
          only announces changes inside a live region it already knows, so one
          that appears together with its first message is often not read. */}
      <div className="toast-viewport">
        <div className="toast-region" role="status" aria-live="polite">
          {polite.map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={dismissToast} />
          ))}
        </div>
        <div className="toast-region" role="alert">
          {urgent.map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={dismissToast} />
          ))}
        </div>
      </div>
    </ToastContext.Provider>
  )
}
