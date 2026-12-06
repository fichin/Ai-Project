// A stand-in for Groq in tests and local development without GROQ_API_KEY:
// deterministic, free, and its answer passes the same checks as a real one.

const KNOWN_SKILLS = [
  'React', 'TypeScript', 'JavaScript', 'HTML', 'CSS', 'Node.js', 'Express', 'GraphQL', 'Redux',
  'TanStack Query', 'Next.js', 'Vue', 'Testing', 'Vitest', 'Jest', 'Playwright', 'Accessibility',
  'Git', 'GitHub Actions', 'PostgreSQL', 'SQL', 'Docker', 'REST', 'Figma',
]

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const mentions = (text, skill) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(skill.toLowerCase())}([^a-z0-9]|$)`).test(text.toLowerCase())

// The first CV line that mentions the skill, as an exact quote.
function quoteFor(cvText, skill) {
  const line = cvText.split('\n').find((candidate) => mentions(candidate, skill))
  return line ? line.trim().slice(0, 300) : null
}

export function mockFitReport({ jobAdText, cvText }) {
  const required = KNOWN_SKILLS.filter((skill) => mentions(jobAdText, skill))
  const matched = []
  const missing = []
  for (const skill of required) {
    const quote = quoteFor(cvText, skill)
    if (quote && quote.length >= 3) matched.push({ skill, evidence: quote })
    else missing.push(skill)
  }
  const score = required.length === 0 ? 0 : Math.round((matched.length / required.length) * 100)
  return {
    required_skills: required.length > 0 ? required : ['Relevant experience'],
    matched,
    missing: required.length > 0 ? missing : ['Relevant experience'],
    score,
    reasons: [`Matched ${matched.length} of ${required.length} skills the ad names (offline mock analysis).`],
  }
}

// Same result shape as callGroqStructured.
export async function callMockModel({ messages }) {
  const data = messages.at(-1).content
  const jobAdText = /<job_ad>\n([\s\S]*?)\n<\/job_ad>/.exec(data)?.[1] ?? ''
  const cvText = /<cv>\n([\s\S]*?)\n<\/cv>/.exec(data)?.[1] ?? ''
  const content = JSON.stringify(mockFitReport({ jobAdText, cvText }))
  return { content, inputTokens: Math.ceil(data.length / 4), outputTokens: Math.ceil(content.length / 4), cutOff: false }
}
