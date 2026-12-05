import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { ToastProvider } from './ToastProvider'
import { useToast } from './useToast'

// A page with one text field (to check focus stays there) and buttons that
// raise toasts, like a real caller would.
function Page() {
  const { showToast } = useToast()
  return (
    <>
      <input aria-label="Search" />
      <button type="button" onClick={() => showToast({ message: 'Saved.', tone: 'success' })}>
        Save
      </button>
      <button type="button" onClick={() => showToast({ message: "Couldn't move the card.", tone: 'error' })}>
        Fail
      </button>
    </>
  )
}

function renderPage() {
  return render(
    <ToastProvider>
      <Page />
    </ToastProvider>,
  )
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('ToastProvider', () => {
  // A screen reader only announces changes inside a live region it already
  // knows. A region born holding its first message is often read by nobody.
  it('has both live regions in the page, empty, before any toast', () => {
    renderPage()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })

  it('adds the first toast into the region that was already there', () => {
    renderPage()
    const region = screen.getByRole('status')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('status')).toBe(region)
    expect(region).toHaveTextContent('Saved.')
  })

  it('shows a success message in the polite status region', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('status')).toHaveTextContent('Saved.')
  })

  it('shows an error in role="alert", so a screen reader reads it out at once', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Fail' }))
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't move the card.")
  })

  it('never takes focus away from what the user was doing', () => {
    renderPage()
    const search = screen.getByRole('textbox', { name: 'Search' })
    search.focus()
    fireEvent.click(screen.getByRole('button', { name: 'Fail' }))
    expect(document.activeElement).toBe(search)
  })

  it('closes itself after 6 seconds', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    act(() => vi.advanceTimersByTime(5999))
    expect(screen.getByText('Saved.')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByText('Saved.')).toBeNull()
  })

  it('stays while the pointer is over it, and gets its full time again after', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const toast = screen.getByText('Saved.').closest('.toast')

    fireEvent.mouseEnter(toast)
    act(() => vi.advanceTimersByTime(20_000))
    expect(screen.getByText('Saved.')).toBeInTheDocument()

    fireEvent.mouseLeave(toast)
    act(() => vi.advanceTimersByTime(5999))
    expect(screen.getByText('Saved.')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByText('Saved.')).toBeNull()
  })

  it('stays while focus is inside it (a keyboard user reaching for Dismiss)', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const dismiss = screen.getByRole('button', { name: 'Dismiss notification' })

    act(() => dismiss.focus())
    act(() => vi.advanceTimersByTime(20_000))
    expect(screen.getByText('Saved.')).toBeInTheDocument()
  })

  it('can be dismissed early with its button', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Fail' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    expect(screen.queryByText("Couldn't move the card.")).toBeNull()
  })

  it('shows at most three at once, dropping the oldest', () => {
    renderPage()
    const fail = screen.getByRole('button', { name: 'Fail' })
    const save = screen.getByRole('button', { name: 'Save' })
    fireEvent.click(save)
    fireEvent.click(fail)
    fireEvent.click(fail)
    fireEvent.click(fail)

    expect(screen.queryByText('Saved.')).toBeNull()
    expect(screen.getAllByText("Couldn't move the card.")).toHaveLength(3)
  })

  it('explains the mistake when used outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => renderHook(() => useToast())).toThrow('useToast must be used inside <ToastProvider>.')
  })
})
