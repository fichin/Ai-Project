import { logger } from '../../lib/logger.js'
import { costUsd } from './pricing.js'
import { AiBusyError } from './groqStructured.js'

export const MESSAGES = {
  busy: 'AI is busy, try again in a minute.',
  unreachable: "The AI service didn't answer. Try again later.",
  invalidTwice: "The AI's answer didn't pass our checks, even on a second try. Try again.",
}

// Why an answer can't be used, or [] when it can. `validate` gets the parsed
// JSON and returns the task's own problems (schema, quotes, ...).
function problemsWith(answer, validate) {
  if (answer.cutOff) return ['The answer was cut off at the token limit.']
  let parsed
  try {
    parsed = JSON.parse(answer.content)
  } catch {
    return ['The answer is not valid JSON.']
  }
  return validate(parsed)
}

const add = (a, b) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0))

// One structured AI task, shared by the fit check and the helpers: call the
// model, validate the answer like user input, retry once told what was wrong.
// Always resolves, never throws: a result ready to save as succeeded (with
// `output`) or failed (with `error`).
export async function runStructuredTask(
  { label, messages, schema, schemaName, validate, promptVersion, inputsHash },
  { model, call },
) {
  const started = Date.now()
  let inputTokens = null
  let outputTokens = null

  const finish = (fields) => ({
    model,
    promptVersion,
    inputsHash,
    inputTokens,
    outputTokens,
    latencyMs: Date.now() - started,
    costUsd: costUsd(model, { inputTokens, outputTokens }),
    ...fields,
  })

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let answer
    try {
      // The fit check names no schema, so its request stays exactly as before.
      answer = await call(schemaName ? { messages, schema, schemaName } : { messages, schema })
    } catch (error) {
      // No retry on a 429: asking again at once only makes the limit worse.
      if (error instanceof AiBusyError) return finish({ status: 'failed', error: MESSAGES.busy })
      logger.warn({ err: error, model }, `${label}: AI call failed`)
      return finish({ status: 'failed', error: MESSAGES.unreachable })
    }
    inputTokens = add(inputTokens, answer.inputTokens)
    outputTokens = add(outputTokens, answer.outputTokens)

    const problems = problemsWith(answer, validate)
    if (problems.length === 0) return finish({ status: 'succeeded', output: JSON.parse(answer.content) })

    logger.warn({ model, attempt, problems }, `${label}: answer rejected`)
    messages = [
      ...messages,
      { role: 'assistant', content: answer.content },
      { role: 'user', content: `Your answer was rejected:\n- ${problems.join('\n- ')}\nAnswer again, fixing these.` },
    ]
  }
  return finish({ status: 'failed', error: MESSAGES.invalidTwice })
}
