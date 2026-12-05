import { useContext } from 'react'
import { ToastContext } from './ToastContext'

// showToast({ message, tone: 'info' | 'success' | 'error', duration }) returns
// the toast's id; dismissToast(id) closes it early.
export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used inside <ToastProvider>.')
  return context
}
