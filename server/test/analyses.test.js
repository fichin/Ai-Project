// Fit analyses through real HTTP, with the offline mock model (no Groq key in
// tests): starting one, listing them, ownership, missing inputs and the caps.
import { startTestApp } from './helpers/app.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { makePdf } from './helpers/pdf.js'
import { countAnalysesByUserSince, createAnalysis } from '../src/db/analysesRepository.js'
import { countAiCallsSince } from '../src/db/aiUsageRepository.js'
import { daysAgo } from '../src/db/postgresClient.js'

let app
let ada

before(async () => {
  app = await startTestApp()
})
after(() => app.close())
beforeEach(async () => {
  await app.reset()
  ada = await app.signedInUser()
})

const JOB_AD = 'Junior Frontend Developer. We need React, TypeScript and GraphQL.'
const CV_TEXT = 'Ada Lovelace\nSkills: React, TypeScript, Vitest\nBuilt a kanban board.'

async function applicationFor(user, rawText = JOB_AD) {
  const { status, body } = await user.request('POST', '/applications', { company: 'Acme', title: 'Frontend Developer', rawText })
  assert.equal(status, 201)
  return body.id
}

async function cvFor(user, text = CV_TEXT) {
  const { body } = await user.upload('/documents', { bytes: makePdf(), name: 'cv.pdf' })
  const saved = await user.request('PATCH', `/documents/${body.id}`, { extractedText: text })
  assert.equal(saved.status, 200)
  return body.id
}

const analyse = (user, applicationId, documentId) =>
  user.request('POST', `/applications/${applicationId}/analyses`, { documentId })

test('an analysis is made, saved and returned: report, model, tokens, not out of date', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)

  const res = await analyse(ada, applicationId, documentId)
  assert.equal(res.status, 201)
  const { id, createdAt, latencyMs, inputTokens, outputTokens, report, ...rest } = res.body
  assert.ok(Number.isInteger(id) && createdAt && latencyMs >= 0 && inputTokens > 0 && outputTokens > 0)
  assert.deepEqual(rest, {
    documentId,
    documentFileName: 'cv.pdf',
    status: 'succeeded',
    error: null,
    model: 'mock',
    promptVersion: 'fit-analysis.v1',
    costUsd: 0,
    isOutdated: false,
  })
  assert.deepEqual(report.matched.map((m) => m.skill), ['React', 'TypeScript'])
  assert.deepEqual(report.missing, ['GraphQL'])

  const list = await ada.request('GET', `/applications/${applicationId}/analyses`)
  assert.equal(list.status, 200)
  assert.deepEqual(list.body, [res.body])
})

test('newest first, and a report is marked out of date once the CV text changes', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)
  const first = await analyse(ada, applicationId, documentId)
  const second = await analyse(ada, applicationId, documentId)

  await ada.request('PATCH', `/documents/${documentId}`, { extractedText: `${CV_TEXT}\nGraphQL APIs.` })
  const { body } = await ada.request('GET', `/applications/${applicationId}/analyses`)
  assert.deepEqual(body.map((a) => a.id), [second.body.id, first.body.id])
  assert.ok(body.every((a) => a.isOutdated))
})

test('bad ids and a missing documentId are a 400, before anything is checked', async () => {
  assert.equal((await analyse(ada, 'abc', 1)).status, 400)
  const res = await ada.request('POST', `/applications/${await applicationFor(ada)}/analyses`, {})
  assert.equal(res.status, 400)
  assert.equal(res.body.error, 'Send the "documentId" of the CV to compare.')
  assert.equal((await ada.request('GET', '/applications/0/analyses')).status, 400)
})

test("another user's application or CV is a 404, and nothing is saved", async () => {
  const bob = await app.signedInUser()
  const adaApplication = await applicationFor(ada)
  const adaCv = await cvFor(ada)
  const bobApplication = await applicationFor(bob)
  const bobCv = await cvFor(bob)

  const notMyApplication = await analyse(bob, adaApplication, bobCv)
  assert.equal(notMyApplication.status, 404)
  assert.equal(notMyApplication.body.error, 'Application not found.')
  const notMyCv = await analyse(bob, bobApplication, adaCv)
  assert.equal(notMyCv.status, 404)
  assert.equal(notMyCv.body.error, 'CV not found.')
  assert.equal((await bob.request('GET', `/applications/${adaApplication}/analyses`)).status, 404)

  const { rows } = await app.pool.query('SELECT count(*)::int AS n FROM analyses')
  assert.equal(rows[0].n, 0)
})

test('an application without job ad text gets a clear 400', async () => {
  const res = await analyse(ada, await applicationFor(ada, ''), await cvFor(ada))
  assert.equal(res.status, 400)
  assert.equal(res.body.error, 'Add the job ad text to this application first.')
})

test('a real user gets 3 analyses a day in tests (10 in production), then a 429', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)
  for (let i = 0; i < 3; i += 1) assert.equal((await analyse(ada, applicationId, documentId)).status, 201)
  const res = await analyse(ada, applicationId, documentId)
  assert.equal(res.status, 429)
  assert.equal(res.body.error, "You've used your 3 fit analyses for today. Try again tomorrow.")
})

test('a demo visitor gets 2 live analyses a day, with the sample CV', async () => {
  const visitor = app.client()
  await visitor.request('POST', '/demo')
  const { body: documents } = await visitor.request('GET', '/documents')
  // The seeded sample report is there, current, and costs neither check.
  const { body: board } = await visitor.request('GET', '/applications')
  const northwind = board.find((a) => a.jobPosting.company === 'Northwind Labs')
  const { body: seeded } = await visitor.request('GET', `/applications/${northwind.id}/analyses`)
  assert.equal(seeded.length, 1)
  assert.equal(seeded[0].model, 'sample')
  assert.equal(seeded[0].isOutdated, false)
  const applicationId = await applicationFor(visitor)

  for (let i = 0; i < 2; i += 1) assert.equal((await analyse(visitor, applicationId, documents[0].id)).status, 201)
  const res = await analyse(visitor, applicationId, documents[0].id)
  assert.equal(res.status, 429)
  assert.match(res.body.error, /your 2 fit analyses/)
})

// A call Groq turned away (429, no tokens) spent nothing: it is saved but uses
// up neither the user's analyses nor the site-wide budget.
test('only analyses that reached the model count towards the caps', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)
  const { rows } = await app.pool.query('SELECT user_id FROM applications WHERE id = $1', [applicationId])
  const userId = rows[0].user_id
  const base = { model: 'm', promptVersion: 'fit-analysis.v1', latencyMs: 5, costUsd: 0, inputsHash: 'h' }
  await createAnalysis({ userId, applicationId, documentId, result: { ...base, status: 'failed', error: 'AI is busy, try again in a minute.', inputTokens: null, outputTokens: null } })
  assert.equal(await countAnalysesByUserSince(userId, daysAgo(1)), 0)
  assert.equal(await countAiCallsSince(daysAgo(1)), 0)

  await createAnalysis({ userId, applicationId, documentId, result: { ...base, status: 'succeeded', report: { score: 1 }, inputTokens: 10, outputTokens: 5 } })
  assert.equal(await countAnalysesByUserSince(userId, daysAgo(1)), 1)
  assert.equal(await countAiCallsSince(daysAgo(1)), 1)
})
