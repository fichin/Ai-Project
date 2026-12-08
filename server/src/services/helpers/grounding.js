import { asData } from '../analysis/prompt.js'
import { evidenceAppears } from '../analysis/evidence.js'

// What every helper shares: the job ad and the CV go in as delimited data, and
// every piece of text that comes back must quote the CV it is based on.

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

// The problems with one piece of text and its quotes, or []. Every quote must
// be in the CV, and every number in the text must be in its own quotes: a real
// quote with an invented "400 users" is still invented.
export function groundingProblems(item, name, { maxText, cvText }) {
  const problems = []
  if (!isShortText(item?.text, maxText)) problems.push(`${name} text is empty or too long.`)
  const quotes = Array.isArray(item?.evidence) ? item.evidence : []
  if (quotes.length < MIN_QUOTES || quotes.length > MAX_QUOTES) {
    return [...problems, `${name} needs ${MIN_QUOTES} to ${MAX_QUOTES} quotes from the CV.`]
  }
  if (quotes.some((quote) => typeof quote !== 'string' || quote.length > MAX_QUOTE || !evidenceAppears(cvText, quote))) {
    return [...problems, `${name} quotes something that is not in the CV.`]
  }
  if (typeof item.text !== 'string') return problems
  const quoted = numbersIn(quotes.join(' '))
  const invented = numbersIn(item.text).filter((number) => !quoted.includes(number))
  if (invented.length > 0) problems.push(`${name} has a number its quotes don't contain: ${invented.join(', ')}.`)
  return problems
}

export const QUOTES_SCHEMA = {
  type: 'array',
  description: `${MIN_QUOTES} to ${MAX_QUOTES} quotes copied exactly from the CV.`,
  items: { type: 'string' },
}
