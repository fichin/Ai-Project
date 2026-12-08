import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { loadMigrations, migrate } from './migrator.js'
import { daysAgo, setPostgresPoolForTests } from './postgresClient.js'
import { createUser, markEmailVerified, updateUserPassword, getUserById } from './usersRepository.js'
import { createSession, getSessionUser } from './sessionsRepository.js'
import { createVerificationToken, consumeVerificationToken } from './emailVerificationRepository.js'
import { createResetToken, consumeResetToken } from './passwordResetRepository.js'
import { createConversation, touchConversation, setConversationTitle } from './conversationsRepository.js'
import { createMessage, countAssistantMessagesByUserSince } from './messagesRepository.js'
import { countAiCallsSince } from './aiUsageRepository.js'
import {
  createNotification,
  markNotificationRead,
  markAllNotificationsRead,
  getUnreadCountForUser,
  listNotificationsForUser,
} from './notificationsRepository.js'
import { updatePreferencesForUser } from './preferencesRepository.js'
import { createProject, updateProject } from './projectsRepository.js'
import { createAgent, updateAgent } from './agentsRepository.js'
import { getStatsForUser, getUsageSeries, getRecentActivity } from './dashboardRepository.js'

// Smoke tests: every query that PR 5 changed runs once against real Postgres
// (PGlite) with the migrated schema. Mocks can't catch a wrong column type.
let db
let userId

before(async () => {
  db = new PGlite()
  const query = (text, params) => db.query(text, params)
  setPostgresPoolForTests({ query, connect: async () => ({ query, release() {} }) })
})

after(async () => {
  setPostgresPoolForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await migrate(db, await loadMigrations())
  userId = (await createUser({ email: 'ada@example.com', name: 'Ada', passwordHash: 'x' })).id
})

async function expire(table) {
  await db.query(`UPDATE ${table} SET expires_at = now() - interval '1 minute'`)
}

test('sessions are valid until expires_at, then rejected', async () => {
  await markEmailVerified(userId)
  const token = await createSession(userId)

  const user = await getSessionUser(token)
  assert.equal(user.id, userId)
  assert.ok(user.email_verified_at instanceof Date)

  await expire('sessions')
  assert.equal(await getSessionUser(token), null)
})

test('email verification and reset tokens honour their expiry', async () => {
  const verify = await createVerificationToken(userId)
  assert.equal(await consumeVerificationToken(verify), userId)

  const reset = await createResetToken(userId)
  await expire('password_reset_tokens')
  assert.equal(await consumeResetToken(reset), null)
})

test('updates stamp updated_at with now()', async () => {
  await db.query(`UPDATE users SET updated_at = now() - interval '1 day'`)
  await updateUserPassword(userId, 'y')
  const user = await getUserById(userId)
  assert.ok(Date.now() - user.updated_at.getTime() < 60_000)

  const project = await createProject(userId, { name: 'P', description: null, status: 'active' })
  assert.ok((await updateProject(project.id, userId, { name: 'P2' })).updated_at instanceof Date)

  const agent = await createAgent(userId, { name: 'G', description: null, status: 'draft', projectId: null })
  assert.ok((await updateAgent(agent.id, userId, { name: 'G2' })).updated_at instanceof Date)

  const conversation = await createConversation(userId, 'Chat')
  await touchConversation(conversation.id)
  await setConversationTitle(conversation.id, 'Renamed')

  await updatePreferencesForUser(userId, { theme: 'dark' })
  const { rows } = await db.query('SELECT updated_at FROM user_preferences WHERE user_id = $1', [userId])
  assert.ok(rows[0].updated_at instanceof Date)
})

test('notifications get a real read_at', async () => {
  await createNotification(userId, { type: 'project_created' })
  await createNotification(userId, { type: 'project_created' })
  assert.equal(await getUnreadCountForUser(userId), 2)
  const [first] = await listNotificationsForUser(userId)

  const read = await markNotificationRead(first.id, userId)
  assert.ok(read.read_at instanceof Date)
  await markAllNotificationsRead(userId)
  assert.equal(await getUnreadCountForUser(userId), 0)
})

test('AI quota counts use a Date boundary', async () => {
  const conversation = await createConversation(userId, 'Chat')
  await createMessage(conversation.id, 'assistant', 'recent')
  const old = await createMessage(conversation.id, 'assistant', 'old')
  await db.query(`UPDATE messages SET created_at = now() - interval '2 days' WHERE id = $1`, [old.id])

  assert.equal(await countAiCallsSince(daysAgo(1)), 1)
  assert.equal(await countAssistantMessagesByUserSince(userId, daysAgo(1)), 1)
})

// One site-wide budget: a helper run that reached the model (tokens known)
// spends it like a chat reply or a fit check; one Groq turned away does not.
test('the site-wide AI budget counts helper runs that reached the model', async () => {
  const { rows } = await db.query(
    `WITH p AS (INSERT INTO job_postings (user_id, company, title) VALUES ($1, 'Acme', 'Dev') RETURNING id),
          a AS (INSERT INTO applications (user_id, job_posting_id) SELECT $1, id FROM p RETURNING id),
          d AS (INSERT INTO documents (user_id, extracted_text) VALUES ($1, 'CV') RETURNING id)
     SELECT a.id AS application_id, d.id AS document_id FROM a, d`,
    [userId],
  )
  const run = (fields) =>
    db.query(
      `INSERT INTO helper_runs (user_id, application_id, document_id, helper, status, output, error, model, prompt_version, inputs_hash, input_tokens)
       VALUES ($1, $2, $3, 'cover_letter', $4, $5, $6, 'm', 'cover-letter.v1', 'h', $7)`,
      [userId, rows[0].application_id, rows[0].document_id, ...fields],
    )
  await run(['failed', null, 'AI is busy, try again in a minute.', null])
  assert.equal(await countAiCallsSince(daysAgo(1)), 0)

  await run(['succeeded', '{}', null, 1200])
  assert.equal(await countAiCallsSince(daysAgo(1)), 1)
})

// A daily budget: without the time filter, the all-time number of runs would
// fill it up for good and stop every AI feature for everyone.
test('the site-wide AI budget only counts helper runs from the last 24 hours', async () => {
  const { rows } = await db.query(
    `WITH p AS (INSERT INTO job_postings (user_id, company, title) VALUES ($1, 'Acme', 'Dev') RETURNING id),
          a AS (INSERT INTO applications (user_id, job_posting_id) SELECT $1, id FROM p RETURNING id),
          d AS (INSERT INTO documents (user_id, extracted_text) VALUES ($1, 'CV') RETURNING id)
     SELECT a.id AS application_id, d.id AS document_id FROM a, d`,
    [userId],
  )
  const runAgo = (interval) =>
    db.query(
      `INSERT INTO helper_runs (user_id, application_id, document_id, helper, status, output, model, prompt_version, inputs_hash, input_tokens, created_at)
       VALUES ($1, $2, $3, 'cv_tailor', 'succeeded', '{}', 'm', 'cv-tailor.v1', 'h', 900, now() - $4::interval)`,
      [userId, rows[0].application_id, rows[0].document_id, interval],
    )
  await runAgo('2 days')
  assert.equal(await countAiCallsSince(daysAgo(1)), 0)

  await runAgo('1 hour')
  assert.equal(await countAiCallsSince(daysAgo(1)), 1)
})

test('dashboard trends, day buckets and activity feed', async () => {
  const conversation = await createConversation(userId, 'Chat')
  await createMessage(conversation.id, 'user', 'today')
  const earlier = await createMessage(conversation.id, 'user', 'ten days ago')
  await db.query(`UPDATE messages SET created_at = now() - interval '10 days' WHERE id = $1`, [earlier.id])

  const stats = await getStatsForUser(userId)
  assert.equal(stats.messages.total, 2)
  assert.equal(stats.messages.last7Days, 1)

  const series = await getUsageSeries(userId, 14)
  const today = new Date().toISOString().slice(0, 10)
  assert.equal(series.at(-1).date, today)
  assert.equal(series.at(-1).count, 1)
  assert.equal(series.reduce((sum, day) => sum + day.count, 0), 2)

  const feed = await getRecentActivity(userId)
  assert.ok(feed[0].timestamp instanceof Date)
})
