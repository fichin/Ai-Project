import { createHash } from 'node:crypto'

// Dollars per million tokens. Groq's free tier costs nothing; a paid model
// added later gets its real prices here, and every saved analysis keeps the
// cost it had on the day it ran.
export const PRICES_PER_MILLION = {
  'openai/gpt-oss-120b': { input: 0, output: 0 },
  'openai/gpt-oss-20b': { input: 0, output: 0 },
}

// Unknown tokens (a call that never reached the model) or an unknown model
// cost nothing we can name: 0, never a guess.
export function costUsd(model, { inputTokens, outputTokens } = {}, prices = PRICES_PER_MILLION) {
  const price = prices[model]
  if (!price || inputTokens == null || outputTokens == null) return 0
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000
}

// What the report was made from: if the CV, the job ad or the prompt changes,
// so does this, and an older report can be shown as out of date.
export function inputsHash({ cvText, jobAdText, promptVersion }) {
  return createHash('sha256').update(JSON.stringify([promptVersion, jobAdText, cvText])).digest('hex')
}
