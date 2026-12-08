import { readFileSync } from 'node:fs'
import { QUOTES_SCHEMA, buildDataMessages, groundingProblems, isShortText, mockAnswer, readDataMessage } from './grounding.js'

// The CV tailor: CV bullets aimed at one job ad, each quoting the CV lines
// it is based on. Bump the version (and add a file) whenever the prompt changes.
const PROMPT_VERSION = 'cv-tailor.v1'
const SYSTEM_PROMPT = readFileSync(new URL(`./prompts/${PROMPT_VERSION}.md`, import.meta.url), 'utf8').trim()

const LIMITS = { minBullets: 1, maxBullets: 6, maxText: 300, maxSkill: 100, maxQuote: 300 }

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
          evidence: QUOTES_SCHEMA,
        },
      },
    },
  },
}

// Every problem found, as short sentences, or [] when the bullets are usable.
function validate(output, { cvText }) {
  if (!output || typeof output !== 'object' || !Array.isArray(output.bullets)) {
    return ['The answer must be an object with a "bullets" list.']
  }
  const { bullets } = output
  if (bullets.length < LIMITS.minBullets || bullets.length > LIMITS.maxBullets) {
    return [`Write ${LIMITS.minBullets} to ${LIMITS.maxBullets} bullets.`]
  }
  return bullets.flatMap((bullet, index) => {
    const name = `Bullet ${index + 1}`
    const skill = isShortText(bullet?.skill, LIMITS.maxSkill) ? [] : [`${name} skill is empty or too long.`]
    return [...skill, ...groundingProblems(bullet, name, { maxText: LIMITS.maxText, cvText })]
  })
}

// The offline stand-in (tests, local development without a Groq key):
// deterministic, free, and it passes the same checks as a real answer.
// One bullet per CV line that names a word from the job ad.
function mockOutput({ jobAdText, cvText }) {
  const words = (text) => text.toLowerCase().match(/[a-z][a-z.+#]{2,}/g) ?? []
  const adWords = new Set(words(jobAdText))
  const lines = cvText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length >= 10 && line.length <= LIMITS.maxQuote)
  const bullets = lines
    .map((line) => ({ line, skill: words(line).find((word) => adWords.has(word)) }))
    .filter(({ skill }) => skill)
    .slice(0, LIMITS.maxBullets)
    .map(({ line, skill }) => ({ skill, text: line.slice(0, LIMITS.maxText), evidence: [line] }))
  if (bullets.length > 0) return { bullets }
  const first = lines[0] ?? cvText.trim().slice(0, 100)
  return { bullets: [{ skill: 'Experience', text: first, evidence: [first] }] }
}

async function mock({ messages }) {
  const { data, jobAdText, cvText } = readDataMessage(messages)
  return mockAnswer(data, mockOutput({ jobAdText, cvText }))
}

export const CV_TAILOR = {
  kind: 'cv_tailor',
  label: 'cv tailor',
  promptVersion: PROMPT_VERSION,
  schemaName: 'cv_tailor',
  schema: SCHEMA,
  buildMessages: (inputs) => buildDataMessages(SYSTEM_PROMPT, inputs),
  validate,
  mock,
}
