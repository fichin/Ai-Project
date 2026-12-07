// The whole chain with the real AuthProvider and the real Register page:
// even when the logout request fails, "Create a free account" must end on
// Register, not be bounced back into the app as a still-signed-in user.
import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import DemoBanner from './DemoBanner'
import Register from '../../pages/Register'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '../../context/AuthProvider'
import { usePreferences } from '../../context/usePreferences'
import { fetchCurrentUser, logoutRequest } from '../auth/authApi'

vi.mock('../auth/authApi')
vi.mock('../../context/usePreferences')

describe('DemoBanner with the real AuthProvider', () => {
  it('reaches Register even when the logout request fails', async () => {
    usePreferences.mockReturnValue({ preferences: null })
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    fetchCurrentUser.mockResolvedValue({ user: { id: 9, name: 'Demo visitor', isDemo: true, expiresAt } })
    logoutRequest.mockRejectedValue(new Error("Couldn't reach the server."))

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/dashboard']}>
            <Routes>
              <Route path="/dashboard" element={<DemoBanner />} />
              <Route path="/register" element={<Register />} />
              <Route path="/assistant" element={<p>Back in the app</p>} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Create a free account' }))

    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument()
    expect(screen.queryByText('Back in the app')).toBeNull()
  })
})
