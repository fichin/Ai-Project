import { readFileSync } from 'node:fs'
import { QUOTES_SCHEMA, buildDataMessages, groundingProblems, mockAnswer, readDataMessage } from './grounding.js'

// The cover letter writer: the body of a letter for one job ad, each
// paragraph quoting the CV lines it is based on. Bump the version (and add a
// file) whenever the prompt changes.
const PROMPT_VERSION = 'cover-letter.v1'
const SYSTEM_PROMPT = readFileSync(new URL(`./prompts/${PROMPT_VERSION}.md`, import.meta.url), 'utf8').trim()

const LIMITS = { minParagraphs: 2, maxParagraphs: 5, maxText: 800 }

// Strict mode: every property required, no extra properties anywhere.
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['paragraphs'],
  properties: {
    paragraphs: {
      type: 'array',
      description: 'The body of the letter, 3 to 4 paragraphs.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'evidence'],
        properties: {
          text: { type: 'string', description: 'One paragraph, using only facts from the evidence.' },
          evidence: QUOTES_SCHEMA,
        },
      },
    },
  },
}

// Every problem found, as short sentences, or [] when the letter is usable.
function validate(output, { cvText }) {
  if (!output || typeof output !== 'object' || !Array.isArray(output.paragraphs)) {
    return ['The answer must be an object with a "paragraphs" list.']
  }
  const { paragraphs } = output
  if (paragraphs.length < LIMITS.minParagraphs || paragraphs.length > LIMITS.maxParagraphs) {
    return [`Write ${LIMITS.minParagraphs} to ${LIMITS.maxParagraphs} paragraphs.`]
  }
  return paragraphs.flatMap((paragraph, index) =>
    groundingProblems(paragraph, `Paragraph ${index + 1}`, { maxText: LIMITS.maxText, cvText }),
  )
}

// The offline stand-in: deterministic, free, passes the real checks. One
// paragraph per CV line, at least two.
function mockOutput({ cvText }) {
  const lines = cvText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length >= 10 && line.length <= 300)
  const used = (lines.length > 0 ? lines : [cvText.trim().slice(0, 100)]).slice(0, 4)
  if (used.length === 1) used.push(used[0])
  return { paragraphs: used.map((line) => ({ text: `From my CV: ${line}`, evidence: [line] })) }
}

async function mock({ messages }) {
  const { data, cvText } = readDataMessage(messages)
  return mockAnswer(data, mockOutput({ cvText }))
}

export const COVER_LETTER = {
  kind: 'cover_letter',
  label: 'cover letter',
  promptVersion: PROMPT_VERSION,
  schemaName: 'cover_letter',
  schema: SCHEMA,
  buildMessages: (inputs) => buildDataMessages(SYSTEM_PROMPT, inputs),
  validate,
  mock,
}
