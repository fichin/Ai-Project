// The shape of a fit report, for Groq's strict structured outputs, and the
// checks strict mode can't make. Strict mode guarantees the JSON has this
// shape; it doesn't promise numbers stay in range, strings stay short, or
// that the lists agree with each other, so validateReport() checks those.

export const LIMITS = {
  maxSkills: 30,
  maxSkillLength: 100,
  // A quote shorter than this proves nothing ("a", "R").
  minEvidenceLength: 3,
  maxEvidenceLength: 300,
  maxReasons: 6,
  maxReasonLength: 300,
}

// Strict mode: every property required, no extra properties anywhere.
export const REPORT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['required_skills', 'matched', 'missing', 'score', 'reasons'],
  properties: {
    required_skills: {
      type: 'array',
      description: 'The skills the job ad asks for, each named once, in the words of the job ad.',
      items: { type: 'string' },
    },
    matched: {
      type: 'array',
      description: 'Required skills the CV shows, each with an exact quote from the CV as evidence.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['skill', 'evidence'],
        properties: {
          skill: { type: 'string', description: 'One of required_skills, spelled the same way.' },
          evidence: { type: 'string', description: 'A short quote copied exactly from the CV.' },
        },
      },
    },
    missing: {
      type: 'array',
      description: 'Required skills the CV does not show.',
      items: { type: 'string' },
    },
    score: { type: 'integer', description: 'How well the CV fits the job, from 0 to 100.' },
    reasons: {
      type: 'array',
      description: 'Up to 6 short reasons for the score.',
      items: { type: 'string' },
    },
  },
}

const key = (skill) => skill.trim().toLowerCase()
const isText = (value) => typeof value === 'string' && value.trim() !== ''

// Every problem found, as short sentences, or [] when the report is usable.
export function validateReport(report) {
  const problems = []
  if (!report || typeof report !== 'object' || Array.isArray(report)) return ['The report is not an object.']

  const { required_skills: required, matched, missing, score, reasons } = report
  if (!Array.isArray(required) || !Array.isArray(matched) || !Array.isArray(missing) || !Array.isArray(reasons)) {
    return ['required_skills, matched, missing and reasons must all be lists.']
  }

  if (!Number.isInteger(score) || score < 0 || score > 100) problems.push('score must be a whole number from 0 to 100.')
  if (required.length === 0) problems.push('required_skills is empty.')
  if (required.length > LIMITS.maxSkills) problems.push(`required_skills has more than ${LIMITS.maxSkills} skills.`)
  if (reasons.length > LIMITS.maxReasons) problems.push(`reasons has more than ${LIMITS.maxReasons} items.`)

  for (const skill of [...required, ...missing]) {
    if (!isText(skill) || skill.length > LIMITS.maxSkillLength) problems.push(`Invalid skill name: ${JSON.stringify(skill)}.`)
  }
  for (const item of matched) {
    if (!isText(item?.skill) || item.skill.length > LIMITS.maxSkillLength) {
      problems.push(`Invalid matched skill: ${JSON.stringify(item?.skill)}.`)
    }
    const evidence = typeof item?.evidence === 'string' ? item.evidence.trim() : ''
    if (evidence.length < LIMITS.minEvidenceLength || item.evidence.length > LIMITS.maxEvidenceLength) {
      problems.push(`Invalid evidence for ${JSON.stringify(item?.skill)}.`)
    }
  }
  for (const reason of reasons) {
    if (!isText(reason) || reason.length > LIMITS.maxReasonLength) problems.push('A reason is empty or too long.')
  }
  if (problems.length > 0) return problems

  // Every required skill is either matched or missing: never both, never neither.
  const requiredKeys = new Set(required.map(key))
  const matchedKeys = matched.map((item) => key(item.skill))
  const missingKeys = missing.map(key)
  for (const skill of [...matchedKeys, ...missingKeys]) {
    if (!requiredKeys.has(skill)) problems.push(`"${skill}" is not one of required_skills.`)
  }
  for (const skill of matchedKeys) {
    if (missingKeys.includes(skill)) problems.push(`"${skill}" is both matched and missing.`)
  }
  for (const skill of requiredKeys) {
    if (!matchedKeys.includes(skill) && !missingKeys.includes(skill)) problems.push(`"${skill}" is neither matched nor missing.`)
  }
  return problems
}
