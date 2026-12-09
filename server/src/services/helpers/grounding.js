import { asData } from '../analysis/prompt.js'
import { evidenceAppears } from '../analysis/evidence.js'

// What every helper shares: the job ad and the CV go in as delimited data, and
// every piece of text that comes back must quote what it is based on.

export function buildDataMessages(systemPrompt, { jobAdText, cvText }) {
  return [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `<job_ad>\n${asData(jobAdText, 'job_ad')}\n</job_ad>\n\n<cv>\n${asData(cvText, 'cv')}\n</cv>`,
    },
  ]
}

// The mocks read the two texts back out of the message they were sent.
export function readDataMessage(messages) {
  const data = messages.at(-1).content
  return {
    data,
    jobAdText: /<job_ad>\n([\s\S]*?)\n<\/job_ad>/.exec(data)?.[1] ?? '',
    cvText: /<cv>\n([\s\S]*?)\n<\/cv>/.exec(data)?.[1] ?? '',
  }
}

export const mockAnswer = (data, output) => {
  const content = JSON.stringify(output)
  return { content, inputTokens: Math.ceil(data.length / 4), outputTokens: Math.ceil(content.length / 4), cutOff: false }
}

const MIN_QUOTES = 1
const MAX_QUOTES = 3
const MAX_QUOTE = 300

export const isShortText = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max
const numbersIn = (text) => text.match(/\d+(?:[.,]\d+)?/g) ?? []

// The problems with a list of quotes, or []: the right number of them, each
// copied from the source it claims to come from ("the CV", "the job ad").
export function quoteProblems(quotes, name, { sourceText, sourceName, min = MIN_QUOTES, max = MAX_QUOTES }) {
  const list = Array.isArray(quotes) ? quotes : []
  if (list.length < min || list.length > max) return [`${name} needs ${min} to ${max} quotes from ${sourceName}.`]
  if (list.some((quote) => typeof quote !== 'string' || quote.length > MAX_QUOTE || !evidenceAppears(sourceText, quote))) {
    return [`${name} quotes something that is not in ${sourceName}.`]
  }
  return []
}

// Every number in the text must be in its own quotes: a real quote with an
// invented "400 users" is still invented. Whole numbers: 40 is not 400.
export function numberProblems(text, quotes, name) {
  if (typeof text !== 'string') return []
  const quoted = numbersIn(quotes.join(' '))
  const invented = numbersIn(text).filter((number) => !quoted.includes(number))
  return invented.length > 0 ? [`${name} has a number its quotes don't contain: ${invented.join(', ')}.`] : []
}

// The problems with one piece of text and its CV quotes, or [].
export function groundingProblems(item, name, { maxText, cvText }) {
  const problems = []
  if (!isShortText(item?.text, maxText)) problems.push(`${name} text is empty or too long.`)
  const quoted = quoteProblems(item?.evidence, name, { sourceText: cvText, sourceName: 'the CV' })
  if (quoted.length > 0) return [...problems, ...quoted]
  return [...problems, ...numberProblems(item.text, item.evidence, name)]
}

export const QUOTES_SCHEMA = {
  type: 'array',
  description: `${MIN_QUOTES} to ${MAX_QUOTES} quotes copied exactly from the CV.`,
  items: { type: 'string' },
}
