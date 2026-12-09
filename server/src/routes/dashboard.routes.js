import { Router } from 'express'
import { getStatsForUser, getUsageSeries, getRecentActivity } from '../db/dashboardRepository.js'
import { listProjectsByUser } from '../db/projectsRepository.js'
import { listRecentHelperRunsForUser } from '../db/helperRunsRepository.js'
import { helperUsageFor, toHelperRunSummary } from '../services/helpers/helperService.js'
import { formatRelativeTime } from '../utils/formatRelativeTime.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const router = Router()

function toRecentProjectDto(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    status: row.status,
    lastUpdated: formatRelativeTime(row.updated_at),
  }
}

const ACTIVITY_LABELS = {
  project_created: 'Project created',
  project_updated: 'Project updated',
  project_deleted: 'Project deleted',
  // Agents were retired (PR 13b); their old events can still be in the feed.
  agent_created: 'Agent created',
  agent_updated: 'Agent updated',
  agent_deleted: 'Agent deleted',
  profile_updated: 'Profile updated',
  preferences_updated: 'Preferences updated',
  conversation_started: 'AI conversation started',
}

// The feed icon only distinguishes project/agent/conversation (see
// ActivityFeed's TYPE_ICONS), so a specific action_type like
// "project_deleted" still maps down to the broader "project" icon category.
function iconCategory(actionType) {
  if (actionType.startsWith('project_')) return 'project'
  if (actionType.startsWith('agent_')) return 'agent'
  if (actionType === 'conversation_started') return 'conversation'
  return 'project'
}

function toActivityDto(row) {
  return {
    id: `${row.action_type}-${row.id}`,
    type: iconCategory(row.action_type),
    title: ACTIVITY_LABELS[row.action_type] ?? 'Activity',
    subtitle: row.title,
    timestamp: row.timestamp,
    relativeTime: formatRelativeTime(row.timestamp),
  }
}

router.get(
  '/dashboard/summary',
  asyncHandler(async (req, res) => {
    const userId = req.user.id

    const { helperRuns, ...stats } = await getStatsForUser(userId)
    const helperUsage = await helperUsageFor({ userId, isDemo: req.user.is_demo })
    const usage = await getUsageSeries(userId, 14)
    const recentProjects = (await listProjectsByUser(userId)).slice(0, 4).map(toRecentProjectDto)
    const recentHelperRuns = (await listRecentHelperRunsForUser(userId, { limit: 6 })).map(toHelperRunSummary)
    const recentActivity = (await getRecentActivity(userId, 8)).map(toActivityDto)

    res.json({ stats: { ...stats, helperRuns: { ...helperRuns, ...helperUsage } }, usage, recentProjects, recentHelperRuns, recentActivity })
  }),
)

export default router
