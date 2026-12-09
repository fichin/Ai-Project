import { describe, expect, it, vi } from 'vitest'
import { getStaticCommandGroups } from './commands'

function navigationLabels() {
  const groups = getStaticCommandGroups({ navigate: vi.fn(), onToggleSidebar: vi.fn(), onOpenActivity: vi.fn(), onLogout: vi.fn() })
  return groups.find((group) => group.id === 'navigation').items.map((item) => item.label)
}

describe('command palette navigation', () => {
  // Agents were retired (PR 13b): nothing creates one any more.
  it('has no agent commands left', () => {
    const groups = getStaticCommandGroups({ navigate: vi.fn(), onToggleSidebar: vi.fn(), onOpenActivity: vi.fn(), onLogout: vi.fn() })
    const labels = groups.flatMap((group) => group.items.map((item) => item.label))
    expect(labels.filter((label) => /agent/i.test(label))).toEqual([])
  })

  it('offers Applications (not "Pipeline"), right after Dashboard', () => {
    expect(navigationLabels()).toEqual(['Dashboard', 'Applications', 'My CV', 'AI Assistant', 'AI helpers', 'Projects', 'Settings'])
  })

  // The label changed, the URL didn't: /applications is not a route.
  it('every navigation entry goes to a page that exists; Applications goes to /pipeline', () => {
    const navigate = vi.fn()
    const groups = getStaticCommandGroups({ navigate, onToggleSidebar: vi.fn(), onOpenActivity: vi.fn(), onLogout: vi.fn() })
    const destinations = {}
    for (const item of groups.find((group) => group.id === 'navigation').items) {
      navigate.mockClear()
      item.onSelect()
      destinations[item.label] = navigate.mock.calls[0]?.[0]
    }
    expect(destinations).toEqual({
      Dashboard: '/dashboard',
      Applications: '/pipeline',
      'My CV': '/cv',
      'AI Assistant': '/assistant',
      'AI helpers': '/agents',
      Projects: '/projects',
      Settings: '/settings',
    })
  })
})
