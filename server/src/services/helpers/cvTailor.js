import { readFileSync } from 'node:fs'
import { asData } from '../analysis/prompt.js'
import { evidenceAppears } from '../analysis/evidence.js'

// The CV tailor: CV bullets aimed at one job ad, each quoting the CV lines
// it is based on. Bump the version (and add a file) whenever the prompt changes.
const PROMPT_VERSION = 'cv-tailor.v1'
const SYSTEM_PROMPT = readFileSync(new URL(`./prompts/${PROMPT_VERSION}.md`, import.meta.url), 'utf8').trim()

const LIMITS = { minBullets: 1, maxBullets: 6, maxText: 300, maxSkill: 100, minQuotes: 1, maxQuotes: 3, maxQuote: 300 }

// Strict mode: every property required, no extra properties anywhere.
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['bullets'],
  properties: {
    bullets: {
      type: 'array',
      description: '3 to 6 CV bullets aimed at the job ad.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['skill', 'text', 'evidence'],
        properties: {
          skill: { type: 'string', description: 'The job ad requirement this bullet speaks to.' },
          text: { type: 'string', description: 'One CV bullet, using only facts from the evidence.' },
          evidence: {
            type: 'array',
            description: '1 to 3 quotes copied exactly from the CV.',
            items: { type: 'string' },
          },
        },
      },
    },
  },
}

const isShortText = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max
const numbersIn = (text) => text.match(/\d+(?:[.,]\d+)?/g) ?? []

// Every problem found, as short sentences, or [] when the bullets are usable.
// A quote must be in the CV, and every number in a bullet must be in its
// quotes: a real quote with an invented "400 users" is still invented.
function validate(output, { cvText }) {
  if (!output || typeof output !== 'object' || !Array.isArray(output.bullets)) {
    return ['The answer must be an object with a "bullets" list.']
  }
  const { bullets } = output
  if (bullets.length < LIMITS.minBullets || bullets.length > LIMITS.maxBullets) {
    return [`Write ${LIMITS.minBullets} to ${LIMITS.maxBullets} bullets.`]
  }
  const problems = []
  bullets.forEach((bullet, index) => {
    const name = `Bullet ${index + 1}`
    if (!isShortText(bullet?.text, LIMITS.maxText)) problems.push(`${name} text is empty or too long.`)
    if (!isShortText(bullet?.skill, LIMITS.maxSkill)) problems.push(`${name} skill is empty or too long.`)
    const quotes = Array.isArray(bullet?.evidence) ? bullet.evidence : []
    if (quotes.length < LIMITS.minQuotes || quotes.length > LIMITS.maxQuotes) {
      problems.push(`${name} needs 1 to 3 quotes from the CV.`)
      return
    }
    if (quotes.some((quote) => typeof quote !== 'string' || quote.length > LIMITS.maxQuote || !evidenceAppears(cvText, quote))) {
      problems.push(`${name} quotes something that is not in the CV.`)
      return
    }
    if (typeof bullet.text !== 'string') return
    const quoted = quotes.join(' ')
    const invented = numbersIn(bullet.text).filter((number) => !numbersIn(quoted).includes(number))
    if (invented.length > 0) problems.push(`${name} has a number its quotes don't contain: ${invented.join(', ')}.`)
  })
  return problems
}

function buildMessages({ jobAdText, cvText }) {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: `<job_ad>\n${asData(jobAdText, 'job_ad')}\n</job_ad>\n\n<cv>\n${asData(cvText, 'cv')}\n</cv>`,
    },
  ]
}

// The offline stand-in (tests, local development without a Groq key):
// deterministic, free, and it passes the same checks as a real answer.
// One bullet per CV line that names a word from the job ad.
function mockOutput({ jobAdText, cvText }) {
  const adWords = new Set(jobAdText.toLowerCase().match(/[a-z][a-z.+#]{2,}/g) ?? [])
  const bullets = cvText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length >= 10 && line.length <= LIMITS.maxQuote)
    .map((line) => ({ line, skill: (line.toLowerCase().match(/[a-z][a-z.+#]{2,}/g) ?? []).find((w) => adWords.has(w)) }))
    .filter(({ skill }) => skill)
    .slice(0, LIMITS.maxBullets)
    .map(({ line, skill }) => ({ skill, text: line.slice(0, LIMITS.maxText), evidence: [line] }))
  return {
    bullets:
      bullets.length > 0
        ? bullets
        : [{ skill: 'Experience', text: cvText.trim().split('\n')[0].slice(0, 100), evidence: [cvText.trim().split('\n')[0].slice(0, 100)] }],
  }
}

async function mock({ messages }) {
  const data = messages.at(-1).content
  const jobAdText = /<job_ad>\n([\s\S]*?)\n<\/job_ad>/.exec(data)?.[1] ?? ''
  const cvText = /<cv>\n([\s\S]*?)\n<\/cv>/.exec(data)?.[1] ?? ''
  const content = JSON.stringify(mockOutput({ jobAdText, cvText }))
  return { content, inputTokens: Math.ceil(data.length / 4), outputTokens: Math.ceil(content.length / 4), cutOff: false }
}

export const CV_TAILOR = {
  kind: 'cv_tailor',
  label: 'cv tailor',
  promptVersion: PROMPT_VERSION,
  schemaName: 'cv_tailor',
  schema: SCHEMA,
  buildMessages,
  validate,
  mock,
}
