import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AppSidebar from './AppSidebar'
import { useAuth } from '../../context/useAuth'

vi.mock('../../context/useAuth')

function renderSidebar(path = '/dashboard') {
  useAuth.mockReturnValue({ user: { name: 'Ada', email: 'ada@example.com', avatarId: 'robot' } })
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppSidebar isOpen={false} onClose={() => {}} isCollapsed={false} onToggleCollapse={() => {}} onLogout={() => {}} />
    </MemoryRouter>,
  )
}

describe('AppSidebar', () => {
  // People see "Applications"; the URL stays /pipeline so saved links and
  // landing pages keep working.
  it('links "Applications" to /pipeline, right after Dashboard', () => {
    renderSidebar()
    const links = screen.getAllByRole('link').filter((link) => link.closest('nav'))
    expect(links.map((link) => link.textContent)).toEqual([
      'Dashboard',
      'Applications',
      'My CV',
      'AI Assistant',
      'AI helpers',
      'Projects',
      'Settings',
    ])
    expect(screen.getByRole('link', { name: 'Applications' })).toHaveAttribute('href', '/pipeline')
    expect(screen.getByRole('link', { name: 'My CV' })).toHaveAttribute('href', '/cv')
    expect(screen.getByRole('link', { name: 'AI helpers' })).toHaveAttribute('href', '/agents')
    expect(screen.queryByText('Pipeline')).toBeNull()
  })

  it('marks Applications as the current page on /pipeline', () => {
    renderSidebar('/pipeline')
    expect(screen.getByRole('link', { name: 'Applications' })).toHaveClass('active')
  })
})
