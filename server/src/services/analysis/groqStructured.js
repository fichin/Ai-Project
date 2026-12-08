// One call to Groq with strict structured outputs: the answer must have the
// shape of the JSON schema. Uses plain fetch, like the chat's Groq provider.

const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions'

// Groq's free tier limits requests and tokens per minute (429).
export class AiBusyError extends Error {
  constructor(retryAfterSeconds) {
    super('Groq rate limit (429).')
    this.name = 'AiBusyError'
    this.retryAfterSeconds = retryAfterSeconds
  }
}

// Any other failure to get an answer: an error status, no connection.
export class AiCallError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'AiCallError'
    this.status = status
  }
}

// schemaName labels the schema for Groq; the fit check's stays 'fit_report'.
export function buildStructuredRequest({ model, messages, schema, schemaName = 'fit_report' }) {
  return {
    model,
    messages,
    response_format: { type: 'json_schema', json_schema: { name: schemaName, strict: true, schema } },
    // Reasoning (gpt-oss) counts towards this too; a cut-off answer is invalid.
    max_tokens: 4096,
    // "low" keeps one analysis well inside the free tier's tokens per minute.
    reasoning_effort: 'low',
  }
}

// { content, inputTokens, outputTokens, cutOff }. Throws AiBusyError on a 429
// and AiCallError otherwise. The key never appears in an error.
export async function callGroqStructured({ apiKey, model, messages, schema, schemaName, fetchImpl = fetch }) {
  let response
  try {
    response = await fetchImpl(GROQ_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(buildStructuredRequest({ model, messages, schema, schemaName })),
    })
  } catch (error) {
    throw new AiCallError(`Could not reach Groq: ${error.message}`)
  }

  if (response.status === 429) {
    const retryAfter = Number(response.headers.get('retry-after'))
    throw new AiBusyError(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null)
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new AiCallError(`Groq answered ${response.status}: ${detail.slice(0, 300)}`, response.status)
  }

  const data = await response.json()
  const choice = data.choices?.[0]
  return {
    content: choice?.message?.content ?? '',
    inputTokens: data.usage?.prompt_tokens ?? null,
    outputTokens: data.usage?.completion_tokens ?? null,
    cutOff: choice?.finish_reason === 'length',
  }
}
