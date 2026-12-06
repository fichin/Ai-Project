import { apiRequest } from '../../lib/apiClient'

// The board's cache key; the moves, adds and deletes update this cache.
export const APPLICATIONS_QUERY_KEY = ['applications']

// The applications API from PR 9. `options` is forwarded to fetch, so a
// query can pass `{ signal }` and be cancelled.
export function fetchApplications(options) {
  return apiRequest('/api/applications', options)
}

// One application, with the full job ad text and its history.
export function fetchApplication(id, options) {
  return apiRequest(`/api/applications/${id}`, options)
}

// The posting's own fields (company, title, the job ad text...).
export function updateJobPostingRequest(id, fields) {
  return apiRequest(`/api/job-postings/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  })
}

export function createApplicationRequest(fields) {
  return apiRequest('/api/applications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  })
}

export function updateApplicationRequest(id, fields) {
  return apiRequest(`/api/applications/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  })
}

// Deletes the whole card: the job posting, the application and its history.
export function deleteApplicationRequest(id) {
  return apiRequest(`/api/applications/${id}`, { method: 'DELETE' })
}
