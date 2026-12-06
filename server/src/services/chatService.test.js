import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  sendChatMessage,
  generateChatReply,
  ConversationNotFoundError,
  ConversationLimitError,
  ConversationQuotaError,
  UserAiQuotaError,
  aiCapsFor,
  defaultChatDeps,
  GlobalAiQuotaError,
} from './chatService.js'
import { countAiCallsSince } from '../db/aiUsageRepository.js'
import { GLOBAL_DAILY_AI_LIMIT_MESSAGE } from '../config/chat.js'
import { env } from '../config/env.js'
import { AiProviderError } from './ai/AiProviderError.js'
import { logger } from '../lib/logger.js'
import { MAX_ASSISTANT_MESSAGES_PER_CONVERSATION } from '../config/chat.js'

const TX = { name: 'transaction client' }

// In-memory stand-ins for the repositories. `writes` records every write and
// which db handle it used, so tests can check it went through the transaction.
function fakeDeps({ conversation = { id: 7 }, history = [], reply = 'AI reply', ...overrides } = {}) {
  const calls = { writes: [], aiMessages: null, transactions: 0 }
  let nextId = 100
  const deps = {
    getConversationByIdForUser: async () => conversation,
    countConversationsByUser: async () => 0,
    countAssistantMessages: async () => 0,
    countAiCallsSince: async () => 0,
    countAssistantMessagesByUserSince: async () => 0,
    listMessagesByConversation: async () => history,
    generateChatReply: async (messages) => {
      calls.aiMessages = messages
      return reply
    },
    withTransaction: async (fn) => {
      calls.transactions++
      return fn(TX)
    },
    createConversation: async (userId, title, db) => {
      calls.writes.push({ op: 'createConversation', db })
      return { id: 55 }
    },
    createMessage: async (conversationId, role, content, db) => {
      calls.writes.push({ op: 'createMessage', role, conversationId, db })
      return { id: nextId++, role, content }
    },
    setConversationTitle: async (id, title, db) => calls.writes.push({ op: 'setTitle', title, db }),
    touchConversation: async (id, db) => calls.writes.push({ op: 'touch', db }),
    ...overrides,
  }
  return { deps, calls }
}

test('existing conversation: AI gets the history plus the new message, both saved in one transaction', async () => {
  const history = [
    { role: 'user', content: 'my app is about recipes' },
    { role: 'assistant', content: 'nice' },
  ]
  const { deps, calls } = fakeDeps({ history })

  const result = await sendChatMessage({ conversationId: 7, message: 'suggest names', userId: 1 }, deps)

  assert.deepEqual(calls.aiMessages, [...history, { role: 'user', content: 'suggest names' }])
  assert.equal(calls.transactions, 1)
  assert.deepEqual(
    calls.writes.map((w) => w.op),
    ['createMessage', 'createMessage', 'touch'],
  )
  assert.ok(calls.writes.every((w) => w.db === TX))
  assert.equal(result.conversationId, 7)
  assert.equal(result.userMessage.role, 'user')
  assert.equal(result.assistantMessage.content, 'AI reply')
})

test('no conversationId: conversation is created inside the transaction and titled', async () => {
  const { deps, calls } = fakeDeps()

  const result = await sendChatMessage({ conversationId: null, message: 'Plan my week', userId: 1 }, deps)

  assert.deepEqual(calls.aiMessages, [{ role: 'user', content: 'Plan my week' }])
  assert.deepEqual(
    calls.writes.map((w) => w.op),
    ['createConversation', 'createMessage', 'setTitle', 'createMessage', 'touch'],
  )
  assert.ok(calls.writes.every((w) => w.db === TX))
  assert.equal(result.conversationId, 55)
  assert.ok(calls.writes.filter((w) => w.op === 'createMessage').every((w) => w.conversationId === 55))
})

test('existing but empty conversation gets a title from the first message', async () => {
  const { deps, calls } = fakeDeps({ history: [] })

  await sendChatMessage({ conversationId: 7, message: 'Hello there', userId: 1 }, deps)

  assert.ok(calls.writes.some((w) => w.op === 'setTitle'))
})

test('AI failure writes nothing: no transaction, no conversation, no messages', async () => {
  const { deps, calls } = fakeDeps({
    generateChatReply: async () => {
      throw new AiProviderError('down')
    },
  })

  await assert.rejects(sendChatMessage({ conversationId: null, message: 'hi', userId: 1 }, deps), AiProviderError)

  assert.equal(calls.transactions, 0)
  assert.deepEqual(calls.writes, [])
})

test('unknown conversation is a 404 and the AI is never called', async () => {
  const { deps, calls } = fakeDeps({ conversation: null })

  await assert.rejects(
    sendChatMessage({ conversationId: 999, message: 'hi', userId: 1 }, deps),
    ConversationNotFoundError,
  )
  assert.equal(calls.aiMessages, null)
})

test('per-conversation reply limit is checked before the AI call', async () => {
  const { deps, calls } = fakeDeps({
    countAssistantMessages: async () => MAX_ASSISTANT_MESSAGES_PER_CONVERSATION,
  })

  await assert.rejects(sendChatMessage({ conversationId: 7, message: 'hi', userId: 1 }, deps), ConversationLimitError)
  assert.equal(calls.aiMessages, null)
})

test('a new conversation is refused when the user is at the conversation cap', async () => {
  const { deps, calls } = fakeDeps({ countConversationsByUser: async () => 1_000 })

  await assert.rejects(
    sendChatMessage({ conversationId: null, message: 'hi', userId: 1 }, deps),
    ConversationQuotaError,
  )
  assert.equal(calls.aiMessages, null)
})

// The logger is silent under tests; the spy records what would have been logged.
const spyOnErrors = (t) => t.mock.method(logger, 'error')

test('generateChatReply: passes the system prompt and messages to the provider', async () => {
  let received
  const provider = { name: 'fake', generateReply: async (input) => ((received = input), 'ok') }
  const messages = [{ role: 'user', content: 'hi' }]

  assert.equal(await generateChatReply(messages, provider), 'ok')
  assert.equal(typeof received.system, 'string')
  assert.deepEqual(received.messages, messages)
})

test('generateChatReply: an empty or blank reply is an AiProviderError', async (t) => {
  const errors = spyOnErrors(t)
  for (const reply of ['', '   ', undefined]) {
    const provider = { name: 'fake', generateReply: async () => reply }
    await assert.rejects(generateChatReply([], provider), AiProviderError)
  }
  assert.equal(errors.mock.callCount(), 3)
  assert.deepEqual(errors.mock.calls[0].arguments[0], { provider: 'fake' })
})

test('generateChatReply: a provider crash becomes an AiProviderError', async (t) => {
  const errors = spyOnErrors(t)
  const provider = {
    name: 'fake',
    generateReply: async () => {
      throw new Error('socket hang up')
    },
  }
  await assert.rejects(generateChatReply([], provider), AiProviderError)
  // The original cause is kept for the logs, though the user sees a generic message.
  const [fields] = errors.mock.calls[0].arguments
  assert.equal(fields.provider, 'fake')
  assert.equal(fields.err.message, 'socket hang up')
})

test('aiCapsFor: demo accounts get the demo caps, everyone else the normal ones', () => {
  assert.equal(aiCapsFor({ isDemo: true }), env.aiUsageCaps.demo)
  assert.equal(aiCapsFor({ isDemo: false }), env.aiUsageCaps)
  assert.equal(aiCapsFor(), env.aiUsageCaps)
})

test('a demo account is stopped at the demo daily cap, a real account is not', async () => {
  const demoCap = env.aiUsageCaps.demo.maxAiMessagesPerUserPerDay
  const { deps } = fakeDeps({ countAssistantMessagesByUserSince: async () => demoCap })
  await assert.rejects(
    sendChatMessage({ conversationId: 7, message: 'hi', userId: 1, isDemo: true }, deps),
    UserAiQuotaError,
  )

  // Only meaningful while the real cap is above the demo cap, as in config/env.js.
  if (env.aiUsageCaps.maxAiMessagesPerUserPerDay > demoCap) {
    await sendChatMessage({ conversationId: 7, message: 'hi', userId: 1 }, deps)
  }
})

// One site-wide AI budget for chat replies and fit analyses (PR 12): if
// analyses used it up today, the chat must refuse too.
test('the chat refuses once the site-wide budget is used up, analyses included', async () => {
  const { deps, calls } = fakeDeps({ countAiCallsSince: async () => env.aiUsageCaps.maxAiCallsPerDay })
  const error = await sendChatMessage({ conversationId: 7, message: 'hi', userId: 1 }, deps).catch((e) => e)
  assert.ok(error instanceof GlobalAiQuotaError)
  assert.equal(error.message, GLOBAL_DAILY_AI_LIMIT_MESSAGE)
  assert.equal(calls.aiMessages, null, 'no AI call')
})

test('the chat checks the budget with the same shared count as the analyses', () => {
  assert.equal(defaultChatDeps.countAiCallsSince, countAiCallsSince)
  assert.equal('countAssistantMessagesSince' in defaultChatDeps, false, 'no second, chat-only count')
})
