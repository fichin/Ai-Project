// The shared loop's own contract, the part the helpers rely on. The fit
// check's behaviour through it is covered by runAnalysis.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MESSAGES, runStructuredTask } from './runStructuredTask.js'

const answer = (value) => ({ content: JSON.stringify(value), inputTokens: 10, outputTokens: 4, cutOff: false })

function fakeModel(...answers) {
  const requests = []
  return { requests, model: 'm', call: async (request) => (requests.push(request), answers.shift()) }
}

const task = (validate) => ({
  label: 'test task',
  messages: [{ role: 'user', content: 'data' }],
  schema: { type: 'object' },
  validate,
  promptVersion: 'test.v1',
  inputsHash: 'h',
})

test('validate gets the parsed answer; a good one comes back as output', async () => {
  const seen = []
  const result = await runStructuredTask(
    task((parsed) => (seen.push(parsed), [])),
    fakeModel(answer({ bullets: ['a'] })),
  )
  assert.deepEqual(seen, [{ bullets: ['a'] }])
  assert.equal(result.status, 'succeeded')
  assert.deepEqual(result.output, { bullets: ['a'] })
  assert.equal(result.promptVersion, 'test.v1')
  assert.equal(result.inputsHash, 'h')
})

test("the task's own problems are sent back once; a failure has no output", async () => {
  const model = fakeModel(answer({ bad: true }), answer({ bad: true }))
  const result = await runStructuredTask(task(() => ['The quote is not in the CV.']), model)
  assert.equal(result.status, 'failed')
  assert.equal(result.error, MESSAGES.invalidTwice)
  assert.equal('output' in result, false)
  assert.match(model.requests[1].messages.at(-1).content, /- The quote is not in the CV\./)
  assert.equal(result.inputTokens, 20)
})
