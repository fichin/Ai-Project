import { describe, expect, it, vi } from 'vitest'
import { getStaticCommandGroups } from './commands'

function navigationLabels() {
  const groups = getStaticCommandGroups({ navigate: vi.fn(), onToggleSidebar: vi.fn(), onOpenActivity: vi.fn(), onLogout: vi.fn() })
  return groups.find((group) => group.id === 'navigation').items.map((item) => item.label)
}

describe('command palette navigation', () => {
  it('offers Applications (not "Pipeline"), right after Dashboard', () => {
    expect(navigationLabels()).toEqual(['Dashboard', 'Applications', 'AI Assistant', 'Agents', 'Projects', 'Settings'])
  })
})
