import { readFileSync } from 'node:fs'

// Bump the version (and add a new file) whenever the prompt changes: each
// saved analysis records which prompt produced it.
export const PROMPT_VERSION = 'fit-analysis.v1'
const SYSTEM_PROMPT = readFileSync(new URL(`./prompts/${PROMPT_VERSION}.md`, import.meta.url), 'utf8').trim()

// The data can't close its own block early: a "</cv>" typed into a CV would
// otherwise end the data and let the rest read like instructions.
export function asData(text, tag) {
  return text.replace(new RegExp(`</?\\s*${tag}\\s*>`, 'gi'), `[${tag} tag removed]`)
}

// OpenAI-compatible messages (Groq): the system prompt, then one user message
// holding both texts as delimited data.
export function buildFitAnalysisMessages({ jobAdText, cvText }) {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: `<job_ad>\n${asData(jobAdText, 'job_ad')}\n</job_ad>\n\n<cv>\n${asData(cvText, 'cv')}\n</cv>`,
    },
  ]
}
