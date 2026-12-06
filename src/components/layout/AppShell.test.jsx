// The topbar of the signed-in app. The children with their own data and
// tests (sidebar, drawers, bell, banner) are stubbed out here.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import AppShell from './AppShell'
import { useAuth } from '../../context/useAuth'
import { usePreferences } from '../../context/usePreferences'
import { DEFAULT_PREFERENCES } from '../../lib/preferences'

vi.mock('../../context/useAuth')
vi.mock('../../context/usePreferences')
vi.mock('./AppSidebar', () => ({ default: () => null }))
vi.mock('./DemoBanner', () => ({ default: () => null }))
vi.mock('../command/CommandPalette', () => ({ default: () => null }))
vi.mock('../activity/ActivityDrawer', () => ({ default: () => null }))
vi.mock('../notifications/NotificationsBell', () => ({ default: () => null }))

function renderShell() {
  useAuth.mockReturnValue({ logout: vi.fn() })
  usePreferences.mockReturnValue({ preferences: DEFAULT_PREFERENCES, updatePreferences: vi.fn() })
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/dashboard" element={<p>Dashboard page</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('AppShell topbar', () => {
  it('shows the page and the topbar tools', () => {
    renderShell()
    expect(screen.getByText('Dashboard page')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open command palette' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open activity' })).toBeInTheDocument()
  })

  // The job-hunt app has no place for the old mini-game (removed in PR 9).
  // The button was labelled "Play SideQuest"; match broadly so a renamed copy
  // is caught too. Checked once by putting the old button back: this failed.
  it('no longer offers the mini-game', () => {
    renderShell()
    expect(screen.queryByRole('button', { name: /side ?quest|game|runner/i })).toBeNull()
    expect(screen.queryByText(/side ?quest/i)).toBeNull()
  })

  // Toasts sit just below the header (see Toast.css). The header's height
  // varies (a demo visitor has a banner above the top bar), so the shell
  // measures where it ends instead of the CSS guessing.
  describe('where the header ends, for the toasts', () => {
    afterEach(() => vi.restoreAllMocks())

    it('publishes the bottom of the top bar as --app-header-bottom, and removes it on unmount', () => {
      const original = Element.prototype.getBoundingClientRect
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function measure() {
        return this.classList.contains('app-topbar') ? { top: 35, bottom: 99, left: 0, right: 1200, width: 1200, height: 64 } : original.call(this)
      })
      const { unmount } = renderShell()
      expect(document.documentElement.style.getPropertyValue('--app-header-bottom')).toBe('99px')

      unmount()
      expect(document.documentElement.style.getPropertyValue('--app-header-bottom')).toBe('')
    })
  })
})
