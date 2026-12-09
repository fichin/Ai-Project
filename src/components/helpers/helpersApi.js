import { apiRequest } from '../../lib/apiClient'

export const helperRunsQueryKey = (applicationId) => ['applications', String(applicationId), 'helper-runs']

// Newest first, every helper together.
export function fetchHelperRuns(applicationId, options) {
  return apiRequest(`/api/applications/${applicationId}/helper-runs`, options)
}

// Answers with the saved run, succeeded or failed (a failed one carries the
// message to show). Refusals (caps, missing text) reject with the message.
export function startHelperRunRequest(applicationId, helper, documentId) {
  return apiRequest(`/api/applications/${applicationId}/helper-runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ helper, documentId }),
  })
}

export const RECENT_HELPER_RUNS_QUERY_KEY = ['helper-runs']

// The AI helpers page: { runs, usedToday, dailyCap }, runs newest first across
// all the user's applications.
export function fetchRecentHelperRuns(options) {
  return apiRequest('/api/helper-runs', options)
}
