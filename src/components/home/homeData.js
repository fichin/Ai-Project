// Static presentation data for the public marketing Home page only.
// Nothing here is fetched from the API or persisted — it exists purely to
// render realistic-looking product previews (dashboard, chat, AI helpers)
// for logged-out visitors. Do not wire these into real endpoints; the actual
// data lives behind auth on /dashboard, /pipeline, /agents, /assistant.

export const heroStats = [
  { icon: 'chat', label: 'AI Conversations', value: 1284, trendPct: 12, secondary: '86 in the last 7 days' },
  { icon: 'folder', label: 'Active Projects', value: 12, secondary: '18 total projects' },
  { icon: 'bot', label: 'AI helper runs', value: 23, secondary: '4 of 10 used today' },
  { icon: 'spark', label: 'AI Messages', value: 4820, trendPct: 18, secondary: '640 in the last 7 days' },
]

// 14 days of synthetic usage counts, shaped like the real /dashboard payload
// (ActivityChart just needs { date, count }[]).
export const usageData = [18, 26, 22, 34, 29, 41, 38, 52, 47, 60, 55, 68, 61, 74].map((count, index) => {
  const date = new Date()
  date.setDate(date.getDate() - (13 - index))
  return { date: date.toISOString().slice(0, 10), count }
})

export const recentProjects = [
  { id: 'p1', name: 'Frontend job search', status: 'active', lastUpdated: '2h ago' },
  { id: 'p2', name: 'Portfolio site redesign', status: 'active', lastUpdated: '5h ago' },
  { id: 'p3', name: 'Learn GraphQL', status: 'planning', lastUpdated: '1d ago' },
]

// Shaped like the dashboard's recentHelperRuns. Made-up companies.
export const recentHelperRuns = [
  { id: 'r1', helper: 'interview_coach', status: 'succeeded', applicationId: 1, company: 'Northwind Labs', title: 'Junior Frontend Developer', relativeTime: '2h ago' },
  { id: 'r2', helper: 'cover_letter', status: 'succeeded', applicationId: 1, company: 'Northwind Labs', title: 'Junior Frontend Developer', relativeTime: '3h ago' },
  { id: 'r3', helper: 'cv_tailor', status: 'succeeded', applicationId: 2, company: 'Blue Harbor', title: 'React Developer', relativeTime: '1d ago' },
]

export const assistantExchange = {
  user: 'Analyze this project and suggest improvements.',
  bullets: [
    'Automate the weekly research summary',
    'Move the portfolio update to Thursday',
    'Add a review step before publishing',
  ],
}

// One example per AI helper for the home page, each with the quote it rests
// on. Made up, like everything in this file.
export const helperExamples = [
  {
    id: 'cv_tailor',
    tag: 'CV TAILOR',
    name: 'Tailored CV bullets',
    line: 'Built a React kanban board with drag and drop, used by 40 club members.',
    quote: 'Built a kanban board with React and dnd-kit, used by 40 people at a local club.',
    source: 'From your CV',
  },
  {
    id: 'cover_letter',
    tag: 'COVER LETTER',
    name: 'Cover letter draft',
    line: 'At Code Club I taught 12 children to build their first web page, and I would love to mentor at your team too.',
    quote: 'Volunteer at Code Club: taught 12 children to build their first web page.',
    source: 'From your CV',
  },
  {
    id: 'interview_coach',
    tag: 'INTERVIEW COACH',
    name: 'Likely question',
    line: 'How do you make sure a component works with a keyboard and a screen reader?',
    quote: 'You care about accessibility and test with a keyboard and a screen reader.',
    source: 'From the job ad',
  },
]

export const commandItems = {
  navigate: [
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', active: true },
    { id: 'applications', label: 'Applications', icon: 'applications' },
    { id: 'cv', label: 'My CV', icon: 'cv' },
    { id: 'helpers', label: 'AI helpers', icon: 'helpers' },
  ],
  actions: [
    { id: 'new-project', label: 'New Project' },
    { id: 'toggle-sidebar', label: 'Toggle Sidebar' },
  ],
}

export const workspaceFeatures = [
  { icon: 'applications', title: 'Applications', description: 'Every application on one board.' },
  { icon: 'fit', title: 'Fit check', description: 'How your CV fits each job ad.' },
  { icon: 'helpers', title: 'AI helpers', description: 'CV bullets, letters and interview prep.' },
  { icon: 'command', title: 'Command Center', description: 'Every page, one keystroke away.' },
]

export const coreLabels = [
  { id: 'engine', label: 'AI ENGINE', top: '6%', left: '2%', primary: true },
  { id: 'applications', label: 'APPLICATIONS', top: '4%', left: '64%', primary: false },
  { id: 'helpers', label: 'AI HELPERS', top: '80%', left: '0%', primary: true },
  { id: 'cv', label: 'MY CV', top: '84%', left: '66%', primary: false },
]
