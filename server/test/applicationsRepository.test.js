// The applications and job postings repositories on a real migrated database
// through the real pg driver (PGlite locally, Postgres 17 in CI).
// First import on purpose: it sets process.env before src/config/env.js runs.
import './helpers/env.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDatabase } from './helpers/db.js'
import { setPostgresPoolForTests } from '../src/db/postgresClient.js'
import {
  countApplicationsByUser,
  createApplication,
  getApplicationByIdForUser,
  listApplicationsByUser,
  updateApplication,
} from '../src/db/applicationsRepository.js'
import { deleteJobPosting, getJobPostingByIdForUser, updateJobPosting } from '../src/db/jobPostingsRepository.js'

let database
let ada
let bob

before(async () => {
  database = await createTestDatabase()
  setPostgresPoolForTests(database.pool)
})

after(async () => {
  setPostgresPoolForTests(null)
  await database.close()
})

beforeEach(async () => {
  await database.truncate()
  ada = await addUser('ada@example.com')
  bob = await addUser('bob@example.com')
})

async function addUser(email) {
  const { rows } = await database.pool.query('INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id', [email, 'Test'])
  return rows[0].id
}

async function count(table) {
  const { rows } = await database.pool.query(`SELECT count(*)::int AS n FROM ${table}`)
  return rows[0].n
}

const posting = (fields = {}) => ({ company: 'Acme', title: 'Junior Frontend Developer', ...fields })

test('create: the posting, the application and its first event, returned together', async () => {
  const created = await createApplication(ada, {
    posting: posting({ url: 'https://acme.example/jobs/1', rawText: 'We use React.', location: 'Remote', seniority: 'junior' }),
    notes: 'Referral from Sam',
  })

  assert.equal(created.status, 'saved')
  assert.equal(created.applied_at, null)
  assert.equal(created.notes, 'Referral from Sam')
  assert.deepEqual(
    { ...created.job_posting, id: undefined },
    { id: undefined, company: 'Acme', title: 'Junior Frontend Developer', url: 'https://acme.example/jobs/1', location: 'Remote', seniority: 'junior', raw_text: 'We use React.' },
  )
  assert.deepEqual(
    created.events.map((e) => [e.from_status, e.to_status]),
    [[null, 'saved']],
  )
})

test('create as "applied" without a date means applied just now', async () => {
  const before = Date.now()
  const created = await createApplication(ada, { posting: posting(), status: 'applied' })
  assert.ok(created.applied_at.getTime() >= before - 1000)

  const dated = await createApplication(ada, { posting: posting(), status: 'applied', appliedAt: new Date('2026-11-20T09:00:00Z') })
  assert.equal(dated.applied_at.toISOString(), '2026-11-20T09:00:00.000Z')
})

test('create is all or nothing: a failing application leaves no orphan posting', async () => {
  await assert.rejects(createApplication(ada, { posting: posting(), status: 'ghosted' }), /applications_status_check/)
  assert.equal(await count('job_postings'), 0)
  assert.equal(await count('application_events'), 0)
})

test("list: only the user's own, newest first, without the long job ad, filterable by status", async () => {
  const first = await createApplication(ada, { posting: posting({ company: 'First', rawText: 'long ad' }) })
  const second = await createApplication(ada, { posting: posting({ company: 'Second' }), status: 'applied' })
  await createApplication(bob, { posting: posting({ company: 'Bob Co' }) })

  const all = await listApplicationsByUser(ada)
  assert.deepEqual(all.map((a) => a.id), [second.id, first.id])
  assert.equal('raw_text' in all[1].job_posting, false)
  assert.equal('events' in all[0], false)

  const applied = await listApplicationsByUser(ada, { status: 'applied' })
  assert.deepEqual(applied.map((a) => a.job_posting.company), ['Second'])
})

test("get: another user's application is not found", async () => {
  const adas = await createApplication(ada, { posting: posting() })
  assert.equal(await getApplicationByIdForUser(adas.id, bob), null)
  assert.equal((await getApplicationByIdForUser(adas.id, ada)).id, adas.id)
})

test('update: a status change is written to the history, in order', async () => {
  const { id } = await createApplication(ada, { posting: posting() })
  await updateApplication(id, ada, { status: 'applied' })
  const updated = await updateApplication(id, ada, { status: 'interviewing' })

  assert.equal(updated.status, 'interviewing')
  assert.deepEqual(
    updated.events.map((e) => [e.from_status, e.to_status]),
    [
      [null, 'saved'],
      ['saved', 'applied'],
      ['applied', 'interviewing'],
    ],
  )
})

// now() is when the transaction started, not when the row was written. Two
// status changes at once: the one that waited for the row lock can carry the
// earlier time. The history must follow the order the rows were written
// (the id), or it reads saved -> (applied -> interviewing) -> (saved -> applied).
test('get: the history is in the order it was written, even when a later event has an earlier time', async () => {
  const { id } = await createApplication(ada, { posting: posting() })
  const created = (await getApplicationByIdForUser(id, ada)).events[0].created_at
  const earlier = new Date(created.getTime() - 60_000)
  const insert = (from, to, at) =>
    database.pool.query(
      'INSERT INTO application_events (application_id, from_status, to_status, created_at) VALUES ($1, $2, $3, $4)',
      [id, from, to, at],
    )
  await insert('saved', 'applied', created)
  await insert('applied', 'interviewing', earlier)

  const chain = (await getApplicationByIdForUser(id, ada)).events.map((e) => [e.from_status, e.to_status])
  assert.deepEqual(chain, [[null, 'saved'], ['saved', 'applied'], ['applied', 'interviewing']])
})

test('update: saving the same status again, or only notes, adds no event', async () => {
  const { id } = await createApplication(ada, { posting: posting() })
  await updateApplication(id, ada, { status: 'saved' })
  const updated = await updateApplication(id, ada, { notes: 'Call on Monday' })

  assert.equal(updated.notes, 'Call on Monday')
  assert.equal(updated.events.length, 1)
})

test('update: moving to "applied" sets applied_at once; a date given wins; null clears a field', async () => {
  const { id } = await createApplication(ada, { posting: posting(), notes: 'x', nextActionAt: new Date('2026-12-10T10:00:00Z') })

  const applied = await updateApplication(id, ada, { status: 'applied' })
  assert.ok(applied.applied_at instanceof Date)

  const later = await updateApplication(id, ada, { status: 'interviewing' })
  assert.equal(later.applied_at.toISOString(), applied.applied_at.toISOString(), 'moving on keeps the date')

  const corrected = await updateApplication(id, ada, { appliedAt: new Date('2026-11-01T08:00:00Z'), notes: null, nextActionAt: null })
  assert.equal(corrected.applied_at.toISOString(), '2026-11-01T08:00:00.000Z')
  assert.equal(corrected.notes, null)
  assert.equal(corrected.next_action_at, null)
})

test("update: another user's application is not found and stays unchanged", async () => {
  const { id } = await createApplication(ada, { posting: posting() })
  assert.equal(await updateApplication(id, bob, { status: 'rejected', notes: 'mine now' }), null)

  const untouched = await getApplicationByIdForUser(id, ada)
  assert.equal(untouched.status, 'saved')
  assert.equal(untouched.notes, null)
  assert.equal(untouched.events.length, 1)
})

test("count: only the user's own applications", async () => {
  await createApplication(ada, { posting: posting() })
  await createApplication(ada, { posting: posting() })
  await createApplication(bob, { posting: posting() })
  assert.equal(await countApplicationsByUser(ada), 2)
  assert.equal(await countApplicationsByUser(bob), 1)
})

test('job postings: update and delete only your own; deleting a posting deletes its application', async () => {
  const created = await createApplication(ada, { posting: posting({ location: 'Berlin' }) })
  const postingId = created.job_posting.id

  assert.equal(await updateJobPosting(postingId, bob, { title: 'Hacked' }), null)
  assert.equal(await getJobPostingByIdForUser(postingId, bob), null)

  const renamed = await updateJobPosting(postingId, ada, { title: 'Frontend Developer', location: null })
  assert.equal(renamed.title, 'Frontend Developer')
  assert.equal(renamed.company, 'Acme', 'untouched fields stay')
  assert.equal(renamed.location, null)

  assert.equal(await deleteJobPosting(postingId, bob), false)
  assert.equal(await deleteJobPosting(postingId, ada), true)
  assert.equal(await count('applications'), 0)
  assert.equal(await count('application_events'), 0)
})
