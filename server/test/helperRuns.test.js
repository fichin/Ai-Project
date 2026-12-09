// AI helper runs through real HTTP, with the offline mock model (no Groq key
// in tests): starting one, listing them, ownership, missing inputs and caps.
import { startTestApp } from './helpers/app.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { makePdf } from './helpers/pdf.js'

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
const CV_TEXT = 'Ada Lovelace\nSkills: React, TypeScript, Vitest\nBuilt a kanban board with React for 40 club members.'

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

const run = (user, applicationId, documentId, helper = 'cv_tailor') =>
  user.request('POST', `/applications/${applicationId}/helper-runs`, { helper, documentId })

test('the CV tailor returns bullets, each quoting the CV, saved with its model and prompt', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)

  const res = await run(ada, applicationId, documentId)

  assert.equal(res.status, 201)
  assert.equal(res.body.helper, 'cv_tailor')
  assert.equal(res.body.status, 'succeeded')
  assert.equal(res.body.model, 'mock')
  assert.equal(res.body.promptVersion, 'cv-tailor.v1')
  assert.equal(res.body.documentId, documentId)
  assert.equal(res.body.documentFileName, 'cv.pdf')
  assert.equal(res.body.isOutdated, false)
  assert.ok(res.body.output.bullets.length >= 1)
  for (const bullet of res.body.output.bullets) {
    for (const quote of bullet.evidence) assert.ok(CV_TEXT.includes(quote), quote)
  }
  assert.equal('document_text' in res.body, false, 'the CV text is never sent back')
})

test('the list is newest first, and a changed CV marks a run out of date', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)
  const first = await run(ada, applicationId, documentId)
  const second = await run(ada, applicationId, documentId)

  const list = await ada.request('GET', `/applications/${applicationId}/helper-runs`)
  assert.equal(list.status, 200)
  assert.deepEqual(list.body.map((r) => r.id), [second.body.id, first.body.id])

  await ada.request('PATCH', `/documents/${documentId}`, { extractedText: `${CV_TEXT}\nLanguages: English` })
  const after = await ada.request('GET', `/applications/${applicationId}/helper-runs`)
  assert.ok(after.body.every((r) => r.isOutdated))
})

test('an unknown helper is a 400', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)
  // null, not undefined: undefined would pick run()'s default, 'cv_tailor'.
  for (const helper of ['job_scout', 'salary_coach', null]) {
    const res = await run(ada, applicationId, documentId, helper)
    assert.equal(res.status, 400, `helper ${helper}`)
    assert.match(res.body.error, /Choose a helper/)
  }
})

test("another user's application or CV is a 404, and nothing is saved", async () => {
  const bob = await app.signedInUser()
  const adaApplication = await applicationFor(ada)
  const adaCv = await cvFor(ada)
  const bobApplication = await applicationFor(bob)
  const bobCv = await cvFor(bob)

  assert.equal((await run(bob, adaApplication, bobCv)).status, 404)
  assert.equal((await run(bob, bobApplication, adaCv)).status, 404)
  assert.equal((await bob.request('GET', `/applications/${adaApplication}/helper-runs`)).status, 404)
  const { rows } = await app.pool.query('SELECT count(*)::int AS n FROM helper_runs')
  assert.equal(rows[0].n, 0)
})

test('without a job ad or CV text, it says what to add first', async () => {
  const noAd = await applicationFor(ada, null)
  const documentId = await cvFor(ada)
  assert.match((await run(ada, noAd, documentId)).body.error, /Add the job ad text/)

  const applicationId = await applicationFor(ada)
  const emptyCv = await cvFor(ada, '   ')
  const res = await run(ada, applicationId, emptyCv)
  assert.equal(res.status, 400)
  assert.match(res.body.error, /This CV has no text/)
})

// Caps pinned in helpers/env.js: 3 helper runs a day for a real account.
test("the daily helper cap is a 429 that says how many, and it doesn't touch the fit check's", async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)
  for (let i = 0; i < 3; i += 1) assert.equal((await run(ada, applicationId, documentId)).status, 201)

  const refused = await run(ada, applicationId, documentId)
  assert.equal(refused.status, 429)
  assert.equal(refused.body.error, "You've used your 3 AI helper runs for today. Try again tomorrow.")
  const fit = await ada.request('POST', `/applications/${applicationId}/analyses`, { documentId })
  assert.equal(fit.status, 201, 'the fit check has its own cap')
})

test('the interview coach returns questions quoting the job ad, with points quoting the CV', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)

  const res = await run(ada, applicationId, documentId, 'interview_coach')

  assert.equal(res.status, 201)
  assert.equal(res.body.helper, 'interview_coach')
  assert.equal(res.body.status, 'succeeded')
  assert.equal(res.body.promptVersion, 'interview-coach.v1')
  assert.ok(res.body.output.questions.length >= 3)
  for (const question of res.body.output.questions) {
    for (const quote of question.jobAdQuotes) assert.ok(JOB_AD.includes(quote), quote)
    for (const point of question.answerPoints) {
      for (const quote of point.evidence) assert.ok(CV_TEXT.includes(quote), quote)
    }
  }
})

// One cap for all three helpers: two CV tailor runs and a cover letter use
// up the 3 a day, so the interview coach is refused too.
test('the interview coach shares the daily helper cap', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)
  for (const helper of ['cv_tailor', 'cv_tailor', 'cover_letter']) {
    assert.equal((await run(ada, applicationId, documentId, helper)).status, 201)
  }
  assert.equal((await run(ada, applicationId, documentId, 'interview_coach')).status, 429)
})

test('the cover letter writer returns paragraphs, each quoting the CV', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)

  const res = await run(ada, applicationId, documentId, 'cover_letter')

  assert.equal(res.status, 201)
  assert.equal(res.body.helper, 'cover_letter')
  assert.equal(res.body.status, 'succeeded')
  assert.equal(res.body.promptVersion, 'cover-letter.v1')
  assert.ok(res.body.output.paragraphs.length >= 2)
  for (const paragraph of res.body.output.paragraphs) {
    for (const quote of paragraph.evidence) assert.ok(CV_TEXT.includes(quote), quote)
  }
})

test('a cover letter is refused once the CV tailor used up the day', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)
  for (let i = 0; i < 3; i += 1) assert.equal((await run(ada, applicationId, documentId, 'cv_tailor')).status, 201)

  const refused = await run(ada, applicationId, documentId, 'cover_letter')
  assert.equal(refused.status, 429)
  assert.match(refused.body.error, /your 3 AI helper runs/)
})

// One cap for all the helpers together, not one per helper: the other way
// round, with cover letter runs inserted directly.
test('runs of other helpers use up the same daily cap', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)
  const { rows } = await app.pool.query('SELECT user_id FROM applications WHERE id = $1', [applicationId])
  for (let i = 0; i < 3; i += 1) {
    await app.pool.query(
      `INSERT INTO helper_runs (user_id, application_id, document_id, helper, status, output, model, prompt_version, inputs_hash, input_tokens)
       VALUES ($1, $2, $3, 'cover_letter', 'succeeded', '{}', 'm', 'cover-letter.v1', 'h', 900)`,
      [rows[0].user_id, applicationId, documentId],
    )
  }

  const refused = await run(ada, applicationId, documentId, 'cv_tailor')
  assert.equal(refused.status, 429)
  assert.match(refused.body.error, /your 3 AI helper runs/)
})

// The seeded drafts must not look stale the moment the demo starts.
test('a demo visitor sees the three samples, none out of date', async () => {
  const visitor = app.client()
  assert.equal((await visitor.request('POST', '/demo')).status, 201)
  const application = (await visitor.request('GET', '/applications')).body.find((a) => a.jobPosting.company === 'Northwind Labs')

  const runs = (await visitor.request('GET', `/applications/${application.id}/helper-runs`)).body
  assert.deepEqual(runs.map((r) => r.helper).sort(), ['cover_letter', 'cv_tailor', 'interview_coach'])
  for (const draft of runs) {
    assert.equal(draft.model, 'sample')
    assert.equal(draft.isOutdated, false, draft.helper)
  }
})

test('a demo visitor gets 2 live helper runs a day', async () => {
  const visitor = app.client()
  assert.equal((await visitor.request('POST', '/demo')).status, 201)
  // The seeded Northwind Labs application comes with its job ad.
  const application = (await visitor.request('GET', '/applications')).body.find((a) => a.jobPosting.company === 'Northwind Labs')
  const [cv] = (await visitor.request('GET', '/documents')).body

  assert.equal((await run(visitor, application.id, cv.id)).status, 201)
  assert.equal((await run(visitor, application.id, cv.id)).status, 201)
  const third = await run(visitor, application.id, cv.id)
  assert.equal(third.status, 429)
  assert.match(third.body.error, /your 2 AI helper runs/)
})

// The AI helpers page and the dashboard: every application's runs together.
test("GET /helper-runs lists the user's recent runs across applications, with today's usage", async () => {
  const documentId = await cvFor(ada)
  const acme = await applicationFor(ada)
  const { body: globex } = await ada.request('POST', '/applications', { company: 'Globex', title: 'React Developer', rawText: JOB_AD })
  await run(ada, acme, documentId, 'cv_tailor')
  await run(ada, globex.id, documentId, 'interview_coach')

  const res = await ada.request('GET', '/helper-runs')
  assert.equal(res.status, 200)
  assert.equal(res.body.usedToday, 2)
  assert.equal(res.body.dailyCap, 3)
  assert.deepEqual(
    res.body.runs.map((r) => [r.helper, r.status, r.applicationId, r.company, r.title]),
    [
      ['interview_coach', 'succeeded', globex.id, 'Globex', 'React Developer'],
      ['cv_tailor', 'succeeded', acme, 'Acme', 'Frontend Developer'],
    ],
  )
  assert.equal(typeof res.body.runs[0].relativeTime, 'string')
  assert.equal('output' in res.body.runs[0], false, 'the list is a summary: drafts stay on the application page')
})

test("GET /helper-runs never shows another user's runs, and a demo has its own cap", async () => {
  await run(ada, await applicationFor(ada), await cvFor(ada))
  const bob = await app.signedInUser()
  assert.deepEqual((await bob.request('GET', '/helper-runs')).body, { runs: [], usedToday: 0, dailyCap: 3 })

  const visitor = app.client()
  assert.equal((await visitor.request('POST', '/demo')).status, 201)
  const demo = (await visitor.request('GET', '/helper-runs')).body
  assert.equal(demo.dailyCap, 2)
  assert.equal(demo.usedToday, 0, 'the seeded sample drafts never reached the model')
})

test('the dashboard counts AI helper runs and shows the recent ones', async () => {
  const applicationId = await applicationFor(ada)
  const documentId = await cvFor(ada)
  await run(ada, applicationId, documentId, 'cover_letter')

  const { body } = await ada.request('GET', '/dashboard/summary')
  assert.deepEqual(body.stats.helperRuns, { total: 1, usedToday: 1, dailyCap: 3 })
  assert.equal('agents' in body.stats, false)
  assert.equal('agentActivity' in body, false)
  assert.deepEqual(
    body.recentHelperRuns.map((r) => [r.helper, r.company]),
    [['cover_letter', 'Acme']],
  )
})
