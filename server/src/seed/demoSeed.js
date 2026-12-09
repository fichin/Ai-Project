import { PROMPT_VERSION } from '../services/analysis/prompt.js'
import { inputsHash } from '../services/analysis/pricing.js'
import { CV_TAILOR } from '../services/helpers/cvTailor.js'
import { COVER_LETTER } from '../services/helpers/coverLetter.js'
import { INTERVIEW_COACH } from '../services/helpers/interviewCoach.js'

// Sample data for a new demo visitor: what a few weeks of real use looks like.
// Later PRs add their own data here (PR 12 added a finished fit report).
//
// Times are "days and hours before the seed runs", so the data always looks
// recent. Every message is more than a day old on purpose: the AI caps count
// assistant replies from the last 24 hours (per user AND for the whole site),
// so recent seeded replies would use up real quota.

const PROJECTS = [
  {
    name: 'Portfolio site redesign',
    description: 'Rebuild my personal site in React, with a case-study page for each project.',
    status: 'active',
    at: [13, 2],
  },
  {
    name: 'Accessibility audit of the old site',
    description: 'Keyboard navigation, colour contrast and screen-reader labels. Found 14 issues, all fixed.',
    status: 'completed',
    at: [12, 6],
  },
  {
    name: 'Frontend job search: spring 2027',
    description: 'Target companies, CV versions and a goal of five applications a week.',
    status: 'planning',
    at: [11, 3],
  },
  {
    name: 'Weather dashboard (course project)',
    description: 'An old practice project, kept for reference.',
    status: 'archived',
    at: [13, 8],
  },
]

const CONVERSATIONS = [
  {
    title: 'Tailoring my CV for a frontend role',
    turns: [
      {
        at: [9, 4],
        user: 'I am applying for a junior frontend role that asks for React, TypeScript and testing. What should my CV lead with?',
        assistant: `Lead with the evidence for the three things they asked for, in their order:

1. **React**: your biggest React project, one line on what it does and one on what you built yourself.
2. **TypeScript**: if a project uses it, say so in the project line instead of only listing it under skills.
3. **Testing**: a number beats an adjective. "215 component tests in CI" says more than "experienced with testing".

Keep the summary at the top to two lines, and cut anything that doesn't support one of those three.`,
      },
      {
        at: [7, 1],
        user: 'Can you show me a stronger bullet for my chat app project?',
        assistant: `Here is a before and after:

| | Bullet |
|---|---|
| Before | Built a chat app with React and Node. |
| After | Built an AI chat app (React, Express, Postgres) with safe Markdown rendering, rate limiting and 380 automated tests running in CI. |

The second one names the stack, shows judgement (security, testing) and gives a number someone can ask you about in the interview.`,
      },
      {
        at: [5, 6],
        user: 'And what should go under skills?',
        assistant: `Group them, so a recruiter can scan the list in five seconds:

- **Languages:** JavaScript, TypeScript, HTML, CSS
- **Frameworks:** React, React Router, TanStack Query, Express
- **Testing:** Vitest, React Testing Library, node:test
- **Tools:** Git, GitHub Actions, Vite, Postgres

Only list what you could answer two questions about.`,
      },
    ],
  },
  {
    title: 'Debouncing a search input in React',
    turns: [
      {
        at: [4, 3],
        user: 'My search box sends a request on every keystroke. How do I fix that?',
        assistant: `Debounce the value: wait until the user stops typing for a moment, then search once.

\`\`\`jsx
function useDebouncedValue(value, delay = 300) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}
\`\`\`

Use \`useDebouncedValue(query)\` as the input to your fetch, not \`query\` itself.`,
      },
      {
        at: [3, 5],
        user: 'Why does the effect return clearTimeout?',
        assistant: `Every keystroke runs the effect again. The cleanup cancels the timer from the *previous* keystroke, so only the last timer survives and fires. Without it, each keystroke would still search, just 300 ms late.`,
      },
      {
        at: [2, 2],
        user: 'How would I test it?',
        assistant: `With fake timers, so the test doesn't really wait:

\`\`\`jsx
vi.useFakeTimers()
const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value), {
  initialProps: { value: 'r' },
})
rerender({ value: 're' })
rerender({ value: 'rea' })
act(() => vi.advanceTimersByTime(300))
expect(result.current).toBe('rea')
\`\`\``,
      },
    ],
  },
]

// Made-up companies; links use example.com, which is reserved for examples.
// history: each status with when it was reached, oldest first (the first is
// when the job was saved). nextActionIn: days and hours from now, because a
// next action is a plan, so it is the one time here that is in the future.
const APPLICATIONS = [
  {
    company: 'Northwind Labs',
    title: 'Junior Frontend Developer',
    url: 'https://jobs.example.com/northwind-labs/junior-frontend',
    location: 'Remote (EU)',
    seniority: 'junior',
    rawText: `We are looking for a junior frontend developer to join our product team.

You will:
- build features in React and TypeScript
- write tests with Vitest and Testing Library
- work with designers on an accessible component library

Nice to have: experience with TanStack Query and GitHub Actions.`,
    history: [['saved', [13, 3]], ['applied', [12, 5]], ['interviewing', [5, 2]]],
    nextActionIn: [2, 4],
    notes: 'Technical interview: live coding in React, 60 minutes. Revise hooks and testing.',
  },
  {
    company: 'Bluebird Health',
    title: 'Frontend Engineer (React)',
    url: 'https://jobs.example.com/bluebird-health/frontend-engineer',
    location: 'Hybrid, Berlin',
    seniority: 'junior',
    history: [['saved', [11, 6]], ['applied', [10, 2]], ['interviewing', [7, 3]], ['offer', [1, 5]]],
    nextActionIn: [3, 0],
    notes: 'Offer received. Ask about the mentoring plan before answering.',
  },
  {
    company: 'Lumen Books',
    title: 'Junior Web Developer',
    url: 'https://jobs.example.com/lumen-books/junior-web',
    location: 'Remote',
    seniority: 'junior',
    history: [['saved', [12, 2]], ['applied', [11, 4]], ['rejected', [4, 1]]],
    notes: 'Feedback: they wanted more TypeScript. Convert one portfolio project.',
  },
  {
    company: 'Atlas Mobility',
    title: 'React Developer',
    url: 'https://jobs.example.com/atlas-mobility/react-developer',
    location: 'Amsterdam',
    seniority: 'mid',
    history: [['saved', [9, 5]], ['applied', [8, 3]]],
    nextActionIn: [1, 2],
    notes: 'Follow up by email if there is no reply.',
  },
  {
    company: 'Pinecrest Studio',
    title: 'UI Developer (Accessibility)',
    url: 'https://jobs.example.com/pinecrest-studio/ui-developer',
    location: 'Remote (EU)',
    seniority: 'junior',
    history: [['saved', [6, 4]], ['applied', [3, 2]]],
  },
  {
    company: 'Harbor Analytics',
    title: 'Graduate Software Engineer',
    url: 'https://jobs.example.com/harbor-analytics/graduate',
    location: 'London',
    seniority: 'intern',
    history: [['saved', [10, 1]], ['applied', [9, 6]], ['withdrawn', [6, 2]]],
    notes: 'Withdrew: the role turned out to be mostly backend Java.',
  },
  {
    company: 'Quill & Co',
    title: 'Frontend Intern',
    url: 'https://jobs.example.com/quill-and-co/frontend-intern',
    location: 'Vienna',
    seniority: 'intern',
    history: [['saved', [2, 3]]],
  },
  {
    company: 'Meridian Travel',
    title: 'Junior Frontend Developer',
    url: 'https://jobs.example.com/meridian-travel/junior-frontend',
    location: 'Remote',
    seniority: 'junior',
    history: [['saved', [1, 4]]],
    nextActionIn: [4, 6],
    notes: 'Applications close on Friday. Tailor the CV first.',
  },
]

// The sample CV: text only (no file), because demo visitors can't upload and
// nothing of theirs should ever reach the storage bucket. A made-up junior
// frontend developer, matching the jobs above, so the CV-to-job analysis
// (PR 12) has something real to compare.
const SAMPLE_CV = {
  at: [13, 6],
  text: `Sam Rivera
Junior Frontend Developer · Remote (EU) · sam.rivera@example.com

SUMMARY
Self-taught frontend developer who builds accessible, well-tested React apps. Looking for a first role in a product team.

SKILLS
Languages: JavaScript, TypeScript, HTML, CSS
Frameworks: React, React Router, TanStack Query, Express
Testing: Vitest, React Testing Library, node:test
Tools: Git, GitHub Actions, Vite, PostgreSQL

PROJECTS
Job-hunt tracker (React, Express, PostgreSQL)
- Kanban board with keyboard and screen-reader support, optimistic updates and rollback.
- 300+ automated tests running in CI on every pull request.

Accessible recipe finder (React, TypeScript)
- Searchable list with debounced input; passes axe checks in light and dark mode.

EXPERIENCE
Volunteer web developer, local food bank (2025-2026)
- Rebuilt the volunteer sign-up page; cut form errors by adding clear inline validation.

EDUCATION
Frontend development course, 2025 (certificate)
B.A. in Graphic Design, 2022`,
}

// A finished fit report for the first job (Northwind Labs) and the sample CV,
// so a demo visitor sees one without spending a live analysis. Every quote is
// copied from SAMPLE_CV (a test runs the real checks on it). Tokens are left
// unknown: it never reached a model, so it uses up neither the demo's daily
// analyses nor the site-wide AI budget.
export const SAMPLE_ANALYSIS_COMPANY = 'Northwind Labs'
export const SAMPLE_REPORT = {
  required_skills: ['React', 'TypeScript', 'Vitest', 'Testing Library', 'Accessibility', 'Component library', 'TanStack Query', 'GitHub Actions'],
  matched: [
    { skill: 'React', evidence: 'Frameworks: React, React Router, TanStack Query, Express' },
    { skill: 'TypeScript', evidence: 'Languages: JavaScript, TypeScript, HTML, CSS' },
    { skill: 'Vitest', evidence: 'Testing: Vitest, React Testing Library, node:test' },
    { skill: 'Testing Library', evidence: 'Testing: Vitest, React Testing Library, node:test' },
    { skill: 'Accessibility', evidence: 'Kanban board with keyboard and screen-reader support' },
    { skill: 'TanStack Query', evidence: 'Frameworks: React, React Router, TanStack Query, Express' },
    { skill: 'GitHub Actions', evidence: 'Tools: Git, GitHub Actions, Vite, PostgreSQL' },
  ],
  missing: ['Component library'],
  score: 86,
  reasons: [
    'The CV shows React, TypeScript and the testing tools the ad asks for.',
    'Both nice-to-haves, TanStack Query and GitHub Actions, are listed.',
    'Accessibility work is shown in a real project (keyboard and screen-reader support).',
    'No experience building a shared component library with designers is mentioned.',
  ],
}

// Finished results from the three AI helpers (PR 13a, 13b), for the same job
// and CV, so a demo visitor sees them without spending a live run. Same rules
// as the sample report: every quote is copied from SAMPLE_CV (or, for the
// interview questions, from the Northwind job ad), every number is in its own
// quotes (a test runs the real checks), and tokens are left unknown.
const RECIPE_FINDER = 'Accessible recipe finder (React, TypeScript)'
const RECIPE_SEARCH = 'Searchable list with debounced input; passes axe checks in light and dark mode.'
const KANBAN = 'Kanban board with keyboard and screen-reader support, optimistic updates and rollback.'
const TESTS_IN_CI = '300+ automated tests running in CI on every pull request.'
const TESTING = 'Testing: Vitest, React Testing Library, node:test'
export const SAMPLE_HELPER_OUTPUTS = {
  cv_tailor: {
    bullets: [
      {
        skill: 'React and TypeScript',
        text: 'Built an accessible recipe finder in React and TypeScript, with a debounced search that passes axe checks in light and dark mode.',
        evidence: [RECIPE_FINDER, RECIPE_SEARCH],
      },
      {
        skill: 'Tests with Vitest and Testing Library',
        text: 'Wrote 300+ automated tests with Vitest and React Testing Library, run in CI on every pull request.',
        evidence: [TESTING, TESTS_IN_CI],
      },
      {
        skill: 'Accessible components',
        text: 'Built a kanban board that works fully with the keyboard and screen readers.',
        evidence: [KANBAN],
      },
      {
        skill: 'TanStack Query',
        text: 'Used TanStack Query for optimistic updates with rollback on a kanban board.',
        evidence: ['Frameworks: React, React Router, TanStack Query, Express', KANBAN],
      },
      {
        skill: 'GitHub Actions',
        text: 'Ran the test suite with GitHub Actions on every pull request.',
        evidence: ['Tools: Git, GitHub Actions, Vite, PostgreSQL', TESTS_IN_CI],
      },
    ],
  },
  cover_letter: {
    paragraphs: [
      {
        text: 'I am applying for the Junior Frontend Developer role in your product team. I am a self-taught frontend developer who builds accessible, well-tested React apps, and I am looking for my first role in a product team.',
        evidence: ['Junior Frontend Developer', 'Self-taught frontend developer who builds accessible, well-tested React apps. Looking for a first role in a product team.'],
      },
      {
        text: 'Your ad asks for tests with Vitest and Testing Library. I use both, and my job-hunt tracker runs 300+ automated tests in CI on every pull request.',
        evidence: [TESTING, TESTS_IN_CI],
      },
      {
        text: 'Accessibility matters to me. My kanban board works with the keyboard and screen readers, and my recipe finder passes axe checks in light and dark mode, so I would enjoy building an accessible component library with your designers.',
        evidence: [KANBAN, RECIPE_SEARCH],
      },
      {
        text: 'I also rebuilt the volunteer sign-up page for a local food bank, where clear inline validation cut form errors. I would bring the same care to your team.',
        evidence: ['Volunteer web developer, local food bank (2025-2026)', 'Rebuilt the volunteer sign-up page; cut form errors by adding clear inline validation.'],
      },
    ],
  },
  // A full answer, a partial one (points and a gap) and one the CV can't
  // answer (only a gap), so the demo shows all three.
  interview_coach: {
    questions: [
      {
        question: 'Tell us about a feature you built with React and TypeScript.',
        jobAdQuotes: ['build features in React and TypeScript'],
        answerPoints: [
          {
            text: 'I built an accessible recipe finder in React and TypeScript, with a debounced search that passes axe checks in light and dark mode.',
            evidence: [RECIPE_FINDER, RECIPE_SEARCH],
          },
        ],
        gap: '',
      },
      {
        question: 'How do you test your components?',
        jobAdQuotes: ['write tests with Vitest and Testing Library'],
        answerPoints: [
          {
            text: 'I write tests with Vitest and React Testing Library. My job-hunt tracker has 300+ automated tests that run in CI on every pull request.',
            evidence: [TESTING, TESTS_IN_CI],
          },
        ],
        gap: '',
      },
      {
        question: 'How would you work with designers on an accessible component library?',
        jobAdQuotes: ['work with designers on an accessible component library'],
        answerPoints: [
          {
            text: 'My kanban board works fully with the keyboard and screen readers.',
            evidence: [KANBAN],
          },
        ],
        gap: 'Your CV shows accessible apps you built on your own, not work with designers. Be ready to say how you would ask for their feedback and use it.',
      },
      {
        question: 'Have you used TanStack Query or GitHub Actions?',
        jobAdQuotes: ['Nice to have: experience with TanStack Query and GitHub Actions.'],
        answerPoints: [
          {
            text: 'I used TanStack Query for optimistic updates with rollback on my kanban board.',
            evidence: ['Frameworks: React, React Router, TanStack Query, Express', KANBAN],
          },
          {
            text: 'I run my test suite with GitHub Actions on every pull request.',
            evidence: ['Tools: Git, GitHub Actions, Vite, PostgreSQL', TESTS_IN_CI],
          },
        ],
        gap: '',
      },
      {
        question: 'What do you expect from working in a product team?',
        jobAdQuotes: ['We are looking for a junior frontend developer to join our product team.'],
        answerPoints: [],
        gap: 'Your CV has no product team job yet. Say so plainly, and say what you want to learn there, for example code review and planning work with others.',
      },
    ],
  },
}

const HOUR = 60 * 60 * 1000

function ago(now, [days, hours]) {
  return new Date(now.getTime() - (days * 24 + hours) * HOUR)
}

// One INSERT per table however many rows: the rows go in as one array per
// column, and unnest() turns them back into rows. A loop with one INSERT per
// row would cost a database round trip each. Table and column names come
// from this file, never from user input.
async function insertMany(client, table, columns, rows, returning) {
  const names = Object.keys(columns)
  const arrays = names.map((name, i) => `$${i + 1}::${columns[name]}[]`)
  const sql =
    `INSERT INTO ${table} (${names.join(', ')}) SELECT * FROM unnest(${arrays.join(', ')})` +
    (returning ? ` RETURNING ${returning}` : '')
  const result = await client.query(
    sql,
    names.map((name) => rows.map((row) => row[name])),
  )
  return result.rows
}

// Runs on the caller's client, inside the caller's transaction: the demo
// user and their data are created together or not at all.
export async function seedDemoUser(client, userId, now = new Date()) {
  const projects = await insertMany(
    client,
    'projects',
    { user_id: 'int', name: 'text', description: 'text', status: 'text', created_at: 'timestamptz', updated_at: 'timestamptz' },
    PROJECTS.map((p) => ({ ...p, user_id: userId, created_at: ago(now, p.at), updated_at: ago(now, p.at) })),
    'id, name',
  )
  // RETURNING order isn't guaranteed for a multi-row insert, so match by name.
  const projectId = new Map(projects.map((p) => [p.name, p.id]))


  const conversations = await insertMany(
    client,
    'conversations',
    { user_id: 'int', title: 'text', created_at: 'timestamptz', updated_at: 'timestamptz' },
    CONVERSATIONS.map((c) => ({
      user_id: userId,
      title: c.title,
      created_at: ago(now, c.turns[0].at),
      // A minute after the last turn's question: when its reply arrived.
      updated_at: new Date(ago(now, c.turns.at(-1).at).getTime() + 60_000),
    })),
    'id, title',
  )
  const conversationId = new Map(conversations.map((c) => [c.title, c.id]))

  const messages = CONVERSATIONS.flatMap((c) =>
    c.turns.flatMap((turn) => {
      const asked = ago(now, turn.at)
      return [
        { conversation_id: conversationId.get(c.title), role: 'user', content: turn.user, created_at: asked },
        {
          conversation_id: conversationId.get(c.title),
          role: 'assistant',
          content: turn.assistant,
          created_at: new Date(asked.getTime() + 60_000),
        },
      ]
    }),
  )
  await insertMany(
    client,
    'messages',
    { conversation_id: 'int', role: 'text', content: 'text', created_at: 'timestamptz' },
    messages,
  )

  const postings = await insertMany(
    client,
    'job_postings',
    {
      user_id: 'int',
      company: 'text',
      title: 'text',
      url: 'text',
      raw_text: 'text',
      location: 'text',
      seniority: 'text',
      created_at: 'timestamptz',
      updated_at: 'timestamptz',
    },
    APPLICATIONS.map((a) => ({
      ...a,
      user_id: userId,
      raw_text: a.rawText ?? null,
      created_at: ago(now, a.history[0][1]),
      updated_at: ago(now, a.history[0][1]),
    })),
    'id, company',
  )
  const postingId = new Map(postings.map((p) => [p.company, p.id]))

  const applications = await insertMany(
    client,
    'applications',
    {
      user_id: 'int',
      job_posting_id: 'int',
      status: 'text',
      applied_at: 'timestamptz',
      next_action_at: 'timestamptz',
      notes: 'text',
      created_at: 'timestamptz',
      updated_at: 'timestamptz',
    },
    APPLICATIONS.map((a) => {
      // When it moved to "applied" (not when it was saved), so the date on the
      // card matches the history. Saved-only applications have none.
      const appliedStep = a.history.find(([status]) => status === 'applied')
      return {
        user_id: userId,
        job_posting_id: postingId.get(a.company),
        status: a.history.at(-1)[0],
        applied_at: appliedStep ? ago(now, appliedStep[1]) : null,
        next_action_at: a.nextActionIn ? ago(now, a.nextActionIn.map((n) => -n)) : null,
        notes: a.notes ?? null,
        created_at: ago(now, a.history[0][1]),
        updated_at: ago(now, a.history.at(-1)[1]),
      }
    }),
    'id, job_posting_id',
  )
  const applicationId = new Map(applications.map((a) => [a.job_posting_id, a.id]))

  // Each step of the history is one event, from the status before it.
  const applicationEvents = APPLICATIONS.flatMap((a) =>
    a.history.map(([status, at], i) => ({
      application_id: applicationId.get(postingId.get(a.company)),
      from_status: i === 0 ? null : a.history[i - 1][0],
      to_status: status,
      created_at: ago(now, at),
    })),
  )
  await insertMany(
    client,
    'application_events',
    { application_id: 'int', from_status: 'text', to_status: 'text', created_at: 'timestamptz' },
    applicationEvents,
  )

  const documents = await insertMany(
    client,
    'documents',
    { user_id: 'int', extracted_text: 'text', created_at: 'timestamptz', updated_at: 'timestamptz' },
    [{ user_id: userId, extracted_text: SAMPLE_CV.text, created_at: ago(now, SAMPLE_CV.at), updated_at: ago(now, SAMPLE_CV.at) }],
    'id',
  )

  const northwind = APPLICATIONS.find((a) => a.company === SAMPLE_ANALYSIS_COMPANY)
  await insertMany(
    client,
    'analyses',
    {
      user_id: 'int',
      application_id: 'int',
      document_id: 'int',
      status: 'text',
      report: 'jsonb',
      model: 'text',
      prompt_version: 'text',
      inputs_hash: 'text',
      created_at: 'timestamptz',
    },
    [
      {
        user_id: userId,
        application_id: applicationId.get(postingId.get(SAMPLE_ANALYSIS_COMPANY)),
        document_id: documents[0].id,
        status: 'succeeded',
        report: JSON.stringify(SAMPLE_REPORT),
        model: 'sample',
        prompt_version: PROMPT_VERSION,
        // Matches the seeded texts, so the report doesn't show as out of date.
        inputs_hash: inputsHash({ cvText: SAMPLE_CV.text, jobAdText: northwind.rawText, promptVersion: PROMPT_VERSION }),
        created_at: ago(now, [1, 2]),
      },
    ],
  )

  const sampleDrafts = [
    [CV_TAILOR, [0, 20]],
    [COVER_LETTER, [0, 19]],
    [INTERVIEW_COACH, [0, 18]],
  ].map(([helper, at]) => ({
    user_id: userId,
    application_id: applicationId.get(postingId.get(SAMPLE_ANALYSIS_COMPANY)),
    document_id: documents[0].id,
    helper: helper.kind,
    status: 'succeeded',
    output: JSON.stringify(SAMPLE_HELPER_OUTPUTS[helper.kind]),
    model: 'sample',
    prompt_version: helper.promptVersion,
    // Matches the seeded texts, so the drafts don't show as out of date.
    inputs_hash: inputsHash({ cvText: SAMPLE_CV.text, jobAdText: northwind.rawText, promptVersion: helper.promptVersion }),
    created_at: ago(now, at),
  }))
  const helperRunColumns = {
    user_id: 'int',
    application_id: 'int',
    document_id: 'int',
    helper: 'text',
    status: 'text',
    output: 'jsonb',
    model: 'text',
    prompt_version: 'text',
    inputs_hash: 'text',
    created_at: 'timestamptz',
  }
  await insertMany(client, 'helper_runs', helperRunColumns, sampleDrafts)

  // The same events the routes log when a user creates or changes things.
  const events = [
    ...PROJECTS.map((p) => ({ type: 'project_created', entity_type: 'project', entity_id: projectId.get(p.name), entity_name: p.name, created_at: ago(now, p.at) })),
  ].map((e) => ({ ...e, user_id: userId }))
  const eventColumns = { user_id: 'int', type: 'text', entity_type: 'text', entity_id: 'int', entity_name: 'text', created_at: 'timestamptz' }
  await insertMany(client, 'activity_events', eventColumns, events)

  // The three newest events also became notifications; the oldest of them was read.
  const newest = [...events].sort((a, b) => b.created_at - a.created_at).slice(0, 3)
  const notifications = newest.map((e, i) => ({
    ...e,
    read_at: i === 2 ? new Date(e.created_at.getTime() + HOUR) : null,
  }))
  await insertMany(client, 'notifications', { ...eventColumns, read_at: 'timestamptz' }, notifications)

  return {
    projects: projects.length,
    conversations: conversations.length,
    messages: messages.length,
    activityEvents: events.length,
    notifications: notifications.length,
    jobPostings: postings.length,
    applications: applications.length,
    applicationEvents: applicationEvents.length,
    documents: documents.length,
    analyses: 1,
    helperRuns: sampleDrafts.length,
  }
}
