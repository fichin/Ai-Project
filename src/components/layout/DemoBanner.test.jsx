import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import DemoBanner from './DemoBanner'
import { useAuth } from '../../context/useAuth'

vi.mock('../../context/useAuth')

const NOW = new Date('2026-12-03T18:00:00.000Z')
const MIN = 60 * 1000
const HOUR = 60 * MIN

function demoUser(msLeft) {
  return { id: 9, name: 'Demo visitor', isDemo: true, expiresAt: new Date(NOW.getTime() + msLeft).toISOString() }
}

function renderBanner(user, logout = vi.fn().mockResolvedValue()) {
  useAuth.mockReturnValue({ user, logout })
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <Routes>
        <Route path="/dashboard" element={<DemoBanner />} />
        <Route path="/register" element={<p>Register page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

const bannerText = () => screen.getByRole('region', { name: 'Demo account' }).textContent

describe('DemoBanner', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('is shown to a demo user, with the time left and what happens to their data', () => {
    renderBanner(demoUser(2 * HOUR + 5 * MIN))
    expect(bannerText()).toContain('Demo account: deleted in 2 h 5 min. Nothing you type here is kept.')
    expect(screen.getByRole('button', { name: 'Create a free account' })).toBeInTheDocument()
  })

  it('is not shown to a real user', () => {
    renderBanner({ id: 1, name: 'Ada', isDemo: false, expiresAt: null })
    expect(screen.queryByRole('region', { name: 'Demo account' })).toBeNull()
  })

  it('shows only minutes in the last hour, and counts down as time passes', () => {
    renderBanner(demoUser(45 * MIN))
    expect(bannerText()).toContain('deleted in 45 min')

    act(() => vi.advanceTimersByTime(10 * MIN))
    expect(bannerText()).toContain('deleted in 35 min')
  })

  it('says the account has expired once the time is up', () => {
    renderBanner(demoUser(1 * MIN))
    act(() => vi.advanceTimersByTime(2 * MIN))
    expect(bannerText()).toContain('Your demo account has expired.')
  })

  it('"Create a free account" ends the demo session first, then opens Register', async () => {
    vi.useRealTimers()
    const logout = vi.fn().mockResolvedValue()
    renderBanner(demoUser(HOUR), logout)

    fireEvent.click(screen.getByRole('button', { name: 'Create a free account' }))

    expect(await screen.findByText('Register page')).toBeInTheDocument()
    expect(logout).toHaveBeenCalledTimes(1)
  })
})
