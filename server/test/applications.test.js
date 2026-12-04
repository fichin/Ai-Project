// The applications API through real HTTP: validation, the response shape,
// status history, delete, the demo cap and the body limit for long job ads.
// Ownership (another user's rows) is in ownership.test.js with the rest.
import { startTestApp } from './helpers/app.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { DEMO_MAX_APPLICATIONS, MAX_JOB_AD_LENGTH } from '../src/config/limits.js'

let app
let user

before(async () => {
  app = await startTestApp()
})
after(() => app.close())
beforeEach(async () => {
  await app.reset()
  user = await app.signedInUser()
})

const job = (fields = {}) => ({ company: 'Acme', title: 'Junior Frontend Developer', ...fields })

async function count(table) {
  const { rows } = await app.pool.query(`SELECT count(*)::int AS n FROM ${table}`)
  return rows[0].n
}

test('create: 201 with the application, its job posting and the first event', async () => {
  const res = await user.request('POST', '/applications', job({
    company: '  Acme  ',
    url: 'https://acme.example/jobs/1',
    rawText: 'We use React.\n\n  - Hooks\n',
    location: 'Remote',
    seniority: 'junior',
    status: 'applied',
    appliedAt: '2026-12-01T09:00:00Z',
    nextActionAt: '2026-12-08T09:00:00Z',
    notes: 'Referral from Sam',
  }))

  assert.equal(res.status, 201)
  const { id, createdAt, updatedAt, jobPosting, events, ...rest } = res.body
  assert.ok(Number.isInteger(id) && createdAt && updatedAt)
  assert.deepEqual(rest, {
    status: 'applied',
    appliedAt: '2026-12-01T09:00:00.000Z',
    nextActionAt: '2026-12-08T09:00:00.000Z',
    notes: 'Referral from Sam',
  })
  assert.deepEqual({ ...jobPosting, id: undefined }, {
    id: undefined,
    company: 'Acme',
    title: 'Junior Frontend Developer',
    url: 'https://acme.example/jobs/1',
    location: 'Remote',
    seniority: 'junior',
    rawText: 'We use React.\n\n  - Hooks\n',
  }, 'company is trimmed; the job ad keeps its line breaks and indentation')
  assert.deepEqual(events.map((e) => [e.fromStatus, e.toStatus]), [[null, 'applied']])
})

test('create: only company and title are required; empty optional fields become null', async () => {
  const res = await user.request('POST', '/applications', job({ url: '  ', location: '', notes: '   ' }))
  assert.equal(res.status, 201)
  assert.equal(res.body.status, 'saved')
  assert.equal(res.body.jobPosting.url, null)
  assert.equal(res.body.jobPosting.location, null)
  assert.equal(res.body.notes, null)
})

test('create: every invalid field is refused with a clear 400, and nothing is saved', async () => {
  const cases = [
    [{ company: undefined }, 'A non-empty "company" field is required.'],
    [{ title: '   ' }, `"title" can't be empty.`],
    [{ company: 42 }, '"company" must be a string.'],
    [{ title: 'x'.repeat(201) }, '"title" must be at most 200 characters.'],
    [{ url: 'acme.example/jobs' }, '"url" must be a full link, like https://example.com/jobs/1.'],
    [{ seniority: 'wizard' }, '"seniority" must be one of: intern, junior, mid, senior, lead.'],
    [{ status: 'ghosted' }, '"status" must be one of: saved, applied, interviewing, offer, rejected, withdrawn.'],
    [{ appliedAt: 'last Tuesday' }, '"appliedAt" must be a date, like 2026-12-04T09:00:00Z.'],
    [{ nextActionAt: 1733300000000 }, '"nextActionAt" must be a date, like 2026-12-04T09:00:00Z.'],
    [{ rawText: 'x'.repeat(MAX_JOB_AD_LENGTH + 1) }, `"rawText" must be at most ${MAX_JOB_AD_LENGTH} characters.`],
    [{ notes: 'x'.repeat(5001) }, '"notes" must be at most 5000 characters.'],
  ]
  for (const [fields, error] of cases) {
    const res = await user.request('POST', '/applications', job(fields))
    assert.equal(res.status, 400, JSON.stringify(fields).slice(0, 80))
    assert.equal(res.body.error, error)
  }
  assert.equal(await count('job_postings'), 0)
})

// PR 10 puts the url in <a href>. A javascript: link there runs code with the
// user's session when clicked, so only web links are stored.
test('the url must be an http or https link: script and data links are refused', async () => {
  const bad = [
    'javascript:alert(document.cookie)',
    'JavaScript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'ftp://acme.example/job.txt',
  ]
  for (const url of bad) {
    const res = await user.request('POST', '/applications', job({ url }))
    assert.equal(res.status, 400, url)
    assert.equal(res.body.error, '"url" must be a full link, like https://example.com/jobs/1.')
  }
  assert.equal(await count('job_postings'), 0)

  const { body: created } = await user.request('POST', '/applications', job({ url: 'HTTPS://acme.example/jobs/1' }))
  assert.equal(created.jobPosting.url, 'HTTPS://acme.example/jobs/1')
  const sneaky = await user.request('PATCH', `/job-postings/${created.jobPosting.id}`, { url: 'javascript:alert(1)' })
  assert.equal(sneaky.status, 400)
  assert.equal((await user.request('GET', `/applications/${created.id}`)).body.jobPosting.url, 'HTTPS://acme.example/jobs/1')
})

// The global JSON limit is 20 KB. A long ad in Cyrillic is about 40 KB.
test('a long job ad in a non-Latin script fits; a huge body is still refused', async () => {
  const longAd = 'ж'.repeat(MAX_JOB_AD_LENGTH)
  const res = await user.request('POST', '/applications', job({ rawText: longAd }))
  assert.equal(res.status, 201)
  assert.equal(res.body.jobPosting.rawText.length, MAX_JOB_AD_LENGTH)

  const huge = await user.request('POST', '/applications', job({ rawText: 'x'.repeat(150_000) }))
  assert.equal(huge.status, 413)
  // Other routes keep the small limit.
  const elsewhere = await user.request('PATCH', '/preferences', { padding: 'x'.repeat(30_000) })
  assert.equal(elsewhere.status, 413)
})

test('list: newest first, without the job ad or history, filterable by status', async () => {
  await user.request('POST', '/applications', job({ company: 'First', rawText: 'long ad' }))
  await user.request('POST', '/applications', job({ company: 'Second', status: 'interviewing' }))

  const all = await user.request('GET', '/applications')
  assert.deepEqual(all.body.map((a) => a.jobPosting.company), ['Second', 'First'])
  assert.equal('rawText' in all.body[1].jobPosting, false)
  assert.equal('events' in all.body[0], false)

  const filtered = await user.request('GET', '/applications?status=interviewing')
  assert.deepEqual(filtered.body.map((a) => a.jobPosting.company), ['Second'])
  assert.equal((await user.request('GET', '/applications?status=ghosted')).status, 400)
})

test('get one: the job ad and the whole history', async () => {
  const { body: created } = await user.request('POST', '/applications', job({ rawText: 'We use React.' }))
  await user.request('PATCH', `/applications/${created.id}`, { status: 'applied' })

  const res = await user.request('GET', `/applications/${created.id}`)
  assert.equal(res.status, 200)
  assert.equal(res.body.jobPosting.rawText, 'We use React.')
  assert.deepEqual(res.body.events.map((e) => [e.fromStatus, e.toStatus]), [[null, 'saved'], ['saved', 'applied']])

  assert.equal((await user.request('GET', '/applications/abc')).status, 400)
  assert.equal((await user.request('GET', '/applications/999999')).status, 404)
})

test('update: status, dates and notes; null clears; posting fields belong to /job-postings', async () => {
  const { body: created } = await user.request('POST', '/applications', job({ notes: 'old' }))

  const res = await user.request('PATCH', `/applications/${created.id}`, {
    status: 'applied',
    nextActionAt: '2026-12-10T10:00:00Z',
    notes: null,
  })
  assert.equal(res.status, 200)
  assert.equal(res.body.status, 'applied')
  assert.ok(res.body.appliedAt, 'moving to applied sets the date')
  assert.equal(res.body.nextActionAt, '2026-12-10T10:00:00.000Z')
  assert.equal(res.body.notes, null)
  assert.equal(res.body.events.length, 2)

  const empty = await user.request('PATCH', `/applications/${created.id}`, {})
  assert.equal(empty.status, 400)
  assert.equal(empty.body.error, 'Send at least one of: status, appliedAt, nextActionAt, notes.')
  assert.equal((await user.request('PATCH', `/applications/${created.id}`, { company: 'Other' })).status, 400)
  assert.equal((await user.request('PATCH', `/applications/${created.id}`, { status: 'hired' })).status, 400)
})

test('edit the job posting: rename, clear an optional field; company stays required', async () => {
  const { body: created } = await user.request('POST', '/applications', job({ location: 'Berlin' }))
  const postingId = created.jobPosting.id

  const res = await user.request('PATCH', `/job-postings/${postingId}`, { title: '  Frontend Developer ', location: null })
  assert.equal(res.status, 200)
  assert.equal(res.body.title, 'Frontend Developer')
  assert.equal(res.body.company, 'Acme')
  assert.equal(res.body.location, null)

  assert.equal((await user.request('PATCH', `/job-postings/${postingId}`, { company: '' })).status, 400)
  assert.equal((await user.request('PATCH', `/job-postings/${postingId}`, { company: null })).status, 400)
  assert.equal((await user.request('PATCH', `/job-postings/${postingId}`, { status: 'offer' })).status, 400)
  assert.equal((await user.request('PATCH', '/job-postings/999999', { title: 'x' })).status, 404)
})

test('delete: the card goes completely (posting, application, history)', async () => {
  const { body: created } = await user.request('POST', '/applications', job())

  assert.equal((await user.request('DELETE', `/applications/${created.id}`)).status, 204)
  assert.equal((await user.request('GET', `/applications/${created.id}`)).status, 404)
  assert.equal((await user.request('DELETE', `/applications/${created.id}`)).status, 404)
  assert.equal(await count('job_postings'), 0)
  assert.equal(await count('application_events'), 0)
})

test(`a demo account can track up to ${DEMO_MAX_APPLICATIONS} applications; a real one is not capped`, async () => {
  const visitor = app.client()
  assert.equal((await visitor.request('POST', '/demo')).status, 201)
  const { body: existing } = await visitor.request('GET', '/applications')

  for (let i = existing.length; i < DEMO_MAX_APPLICATIONS; i += 1) {
    assert.equal((await visitor.request('POST', '/applications', job())).status, 201)
  }
  const over = await visitor.request('POST', '/applications', job())
  assert.equal(over.status, 429)
  assert.equal(over.body.error, `Demo accounts can track up to ${DEMO_MAX_APPLICATIONS} applications. Create a free account to add more.`)

  for (let i = 0; i <= DEMO_MAX_APPLICATIONS; i += 1) {
    assert.equal((await user.request('POST', '/applications', job())).status, 201)
  }
})
