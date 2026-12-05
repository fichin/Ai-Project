// Search and the seniority filter, as a plain function so it's easy to test.
export const SENIORITY_OPTIONS = [
  { id: 'all', label: 'All levels' },
  { id: 'intern', label: 'Intern' },
  { id: 'junior', label: 'Junior' },
  { id: 'mid', label: 'Mid-level' },
  { id: 'senior', label: 'Senior' },
  { id: 'lead', label: 'Lead' },
]

// Matches the company or the job title. A posting without a seniority only
// shows under "All levels".
export function filterApplications(applications, { search = '', seniority = 'all' } = {}) {
  // Both sides lower case: people type "North" for "Northwind Labs".
  const query = search.trim().toLowerCase()
  return applications.filter(({ jobPosting }) => {
    const matchesSearch =
      query === '' ||
      jobPosting.company.toLowerCase().includes(query) ||
      jobPosting.title.toLowerCase().includes(query)
    const matchesSeniority = seniority === 'all' || jobPosting.seniority === seniority
    return matchesSearch && matchesSeniority
  })
}
