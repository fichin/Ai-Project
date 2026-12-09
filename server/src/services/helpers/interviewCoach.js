import { readFileSync } from 'node:fs'
import {
  QUOTES_SCHEMA,
  buildDataMessages,
  groundingProblems,
  isShortText,
  mockAnswer,
  numberProblems,
  quoteProblems,
  readDataMessage,
} from './grounding.js'

// The interview coach: likely questions for one job ad. Each question quotes
// the job ad it comes from, each answer point quotes the CV, and the gap says
// honestly what the CV doesn't show. Bump the version (and add a file)
// whenever the prompt changes.
const PROMPT_VERSION = 'interview-coach.v1'
const SYSTEM_PROMPT = readFileSync(new URL(`./prompts/${PROMPT_VERSION}.md`, import.meta.url), 'utf8').trim()

const LIMITS = {
  minQuestions: 3,
  maxQuestions: 5,
  maxQuestion: 200,
  maxJobAdQuotes: 2,
  maxPoints: 3,
  maxPointText: 300,
  maxGap: 300,
}

// Strict mode: every property required, no extra properties anywhere. "No
// gap" is an empty string, not a missing property.
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      description: '3 to 5 likely interview questions for this job.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['question', 'jobAdQuotes', 'answerPoints', 'gap'],
        properties: {
          question: { type: 'string', description: 'The question, as the interviewer would ask it.' },
          jobAdQuotes: {
            type: 'array',
            description: '1 or 2 quotes copied exactly from the job ad.',
            items: { type: 'string' },
          },
          answerPoints: {
            type: 'array',
            description: '0 to 3 points for the answer, each based only on its CV quotes.',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['text', 'evidence'],
              properties: {
                text: { type: 'string', description: 'One point, using only facts from the evidence.' },
                evidence: QUOTES_SCHEMA,
              },
            },
          },
          gap: { type: 'string', description: 'What the CV does not show and how to prepare honestly, or "".' },
        },
      },
    },
  },
}

function questionProblems(question, index, { cvText, jobAdText }) {
  const name = `Question ${index + 1}`
  const problems = []
  if (!isShortText(question?.question, LIMITS.maxQuestion)) problems.push(`${name} is empty or too long.`)

  const quoted = quoteProblems(question?.jobAdQuotes, name, {
    sourceText: jobAdText,
    sourceName: 'the job ad',
    max: LIMITS.maxJobAdQuotes,
  })
  problems.push(...(quoted.length > 0 ? quoted : numberProblems(question.question, question.jobAdQuotes, name)))

  const points = Array.isArray(question?.answerPoints) ? question.answerPoints : []
  if (points.length > LIMITS.maxPoints) {
    problems.push(`${name} has more than ${LIMITS.maxPoints} answer points.`)
  } else {
    points.forEach((point, pointIndex) => {
      problems.push(...groundingProblems(point, `${name}, point ${pointIndex + 1}`, { maxText: LIMITS.maxPointText, cvText }))
    })
  }

  const gap = typeof question?.gap === 'string' ? question.gap : ''
  if (gap.length > LIMITS.maxGap) problems.push(`${name} gap is too long.`)
  // points is [] whether the list is empty (what strict mode sends) or missing.
  if (points.length === 0 && gap.trim() === '') problems.push(`${name} has no answer points, so it needs a gap.`)
  return problems
}

// Every problem found, as short sentences, or [] when the prep is usable.
function validate(output, { cvText, jobAdText }) {
  if (!output || typeof output !== 'object' || !Array.isArray(output.questions)) {
    return ['The answer must be an object with a "questions" list.']
  }
  const { questions } = output
  if (questions.length < LIMITS.minQuestions || questions.length > LIMITS.maxQuestions) {
    return [`Write ${LIMITS.minQuestions} to ${LIMITS.maxQuestions} questions.`]
  }
  return questions.flatMap((question, index) => questionProblems(question, index, { cvText, jobAdText }))
}

const usableLines = (text, max) =>
  text
    .split(/\n|(?<=\.)\s+/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 10 && line.length <= max)

// The offline stand-in: deterministic, free, passes the real checks. One
// question per job ad line (at least three), each answered with a CV line
// while they last; the rest get a gap.
function mockOutput({ jobAdText, cvText }) {
  const adLines = usableLines(jobAdText, 300)
  const quotes = adLines.length > 0 ? adLines : [jobAdText.trim().slice(0, 100)]
  const cvLines = usableLines(cvText, 280)
  const count = Math.min(Math.max(quotes.length, LIMITS.minQuestions), LIMITS.maxQuestions)
  return {
    questions: Array.from({ length: count }, (_, index) => {
      const cvLine = cvLines[index]
      return {
        question: 'How does your experience fit this part of the job ad?',
        jobAdQuotes: [quotes[index % quotes.length]],
        answerPoints: cvLine ? [{ text: `From my CV: ${cvLine}`, evidence: [cvLine] }] : [],
        gap: cvLine ? '' : 'Your CV says nothing about this yet: say so honestly, and how you would learn it.',
      }
    }),
  }
}

async function mock({ messages }) {
  const { data, jobAdText, cvText } = readDataMessage(messages)
  return mockAnswer(data, mockOutput({ jobAdText, cvText }))
}

export const INTERVIEW_COACH = {
  kind: 'interview_coach',
  label: 'interview prep',
  promptVersion: PROMPT_VERSION,
  schemaName: 'interview_coach',
  schema: SCHEMA,
  buildMessages: (inputs) => buildDataMessages(SYSTEM_PROMPT, inputs),
  validate,
  mock,
}
