import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import Login from './Login'
import { useAuth } from '../context/useAuth'
import { usePreferences } from '../context/usePreferences'
import { fetchPreferences } from '../components/preferences/preferencesApi'

vi.mock('../context/useAuth')
vi.mock('../context/usePreferences')
vi.mock('../components/preferences/preferencesApi')

function renderLogin() {
  return render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>,
  )
}

describe('Login — show/hide password toggle', () => {
  beforeEach(() => {
    useAuth.mockReturnValue({ user: null, isLoading: false, login: vi.fn() })
    usePreferences.mockReturnValue({ preferences: null })
  })

  it('hides the password by default and reveals it as plain text when toggled', () => {
    renderLogin()
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'whatever' } })

    expect(screen.getByLabelText(/Password/)).toHaveAttribute('type', 'password')

    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(screen.getByLabelText(/Password/)).toHaveAttribute('type', 'text')

    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(screen.getByLabelText(/Password/)).toHaveAttribute('type', 'password')
  })
})

describe('Login — error messaging', () => {
  it('shows the server message for invalid credentials rather than a generic message', async () => {
    const error = new Error('Invalid email or password.')
    const login = vi.fn().mockRejectedValue(error)
    useAuth.mockReturnValue({ user: null, isLoading: false, login })
    usePreferences.mockReturnValue({ preferences: null })

    renderLogin()
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } })
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'wrong-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByText('Invalid email or password.')).toBeInTheDocument()
    expect(fetchPreferences).not.toHaveBeenCalled()
  })
})

describe('Login — Try the demo', () => {
  beforeEach(() => {
    usePreferences.mockReturnValue({ preferences: null })
  })

  function renderAtLogin() {
    return render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/dashboard" element={<p>Dashboard page</p>} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('no longer shows the shared demo@example.com credentials', () => {
    useAuth.mockReturnValue({ user: null, isLoading: false, login: vi.fn(), startDemo: vi.fn() })
    renderAtLogin()
    expect(document.body.textContent).not.toMatch(/demo@example\.com/)
    expect(document.body.textContent).not.toMatch(/Demo1234/)
  })

  it('starts a demo and opens the dashboard, like a login', async () => {
    const startDemo = vi.fn().mockResolvedValue()
    useAuth.mockReturnValue({ user: null, isLoading: false, login: vi.fn(), startDemo })
    renderAtLogin()

    fireEvent.click(screen.getByRole('button', { name: 'Try the demo' }))

    expect(await screen.findByText('Dashboard page')).toBeInTheDocument()
    expect(startDemo).toHaveBeenCalledTimes(1)
  })

  it('shows a loading state, and two quick clicks start only one demo', async () => {
    let finish
    const startDemo = vi.fn(() => new Promise((resolve) => (finish = resolve)))
    useAuth.mockReturnValue({ user: null, isLoading: false, login: vi.fn(), startDemo })
    renderAtLogin()

    // Both clicks inside one act: React hasn't re-rendered (or disabled the
    // button) in between, like a fast double click in a real browser.
    const button = screen.getByRole('button', { name: 'Try the demo' })
    act(() => {
      button.click()
      button.click()
    })

    expect(screen.getByRole('button', { name: 'Creating your demo...' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Log in' })).toBeDisabled()
    expect(startDemo).toHaveBeenCalledTimes(1)
    await act(async () => finish())
  })

  it('shows the server message on 429 (too many demos from this network)', async () => {
    const error = Object.assign(new Error('Too many demo accounts from this network. Please try again in an hour.'), {
      status: 429,
    })
    useAuth.mockReturnValue({ user: null, isLoading: false, login: vi.fn(), startDemo: vi.fn().mockRejectedValue(error) })
    renderAtLogin()

    fireEvent.click(screen.getByRole('button', { name: 'Try the demo' }))

    expect(await screen.findByText(/Too many demo accounts from this network/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try the demo' })).toBeEnabled()
  })

  it('on 503 says the demo is full and roughly when to come back', async () => {
    const error = Object.assign(new Error('The demo is full right now. Please try again later.'), {
      status: 503,
      retryAfter: 2400,
    })
    useAuth.mockReturnValue({ user: null, isLoading: false, login: vi.fn(), startDemo: vi.fn().mockRejectedValue(error) })
    renderAtLogin()

    fireEvent.click(screen.getByRole('button', { name: 'Try the demo' }))

    expect(
      await screen.findByText('The demo is full right now. Please try again in about 40 minutes.'),
    ).toBeInTheDocument()
  })
})
