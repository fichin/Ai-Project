import { apiRequest } from '../../lib/apiClient'

// Same limit as MAX_JOB_AD_LENGTH in server/src/config/limits.js.
export const MAX_JOB_AD_TEXT = 20_000

export const analysesQueryKey = (applicationId) => ['applications', String(applicationId), 'analyses']

// Newest first: the first one is the latest check.
export function fetchAnalyses(applicationId, options) {
  return apiRequest(`/api/applications/${applicationId}/analyses`, options)
}

// Answers with the saved analysis, succeeded or failed (a failed one carries
// the message to show). Refusals (caps, missing text) reject with the message.
export function startAnalysisRequest(applicationId, documentId) {
  return apiRequest(`/api/applications/${applicationId}/analyses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ documentId }),
  })
}
