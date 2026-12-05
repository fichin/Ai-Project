// The board's columns, left to right. The ids mirror APPLICATION_STATUSES in
// server/src/db/applicationsRepository.js (and the CHECKs in migration 0005).
export const PIPELINE_STATUSES = [
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Applied' },
  { id: 'interviewing', label: 'Interviewing' },
  { id: 'offer', label: 'Offer' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'withdrawn', label: 'Withdrawn' },
]

// Every status gets a list, even an empty one, so every column renders.
export function groupByStatus(applications) {
  const groups = Object.fromEntries(PIPELINE_STATUSES.map((status) => [status.id, []]))
  for (const application of applications) groups[application.status]?.push(application)
  return groups
}
