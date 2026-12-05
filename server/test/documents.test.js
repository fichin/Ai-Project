// CV uploads through real HTTP: what is accepted, what is refused (and that a
// refusal stores nothing), the text, the cap, delete and download.
// Ownership (another user's documents) is in ownership.test.js.
import { startTestApp } from './helpers/app.js'
import { UPLOADS_DIR } from './helpers/env.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { makePdf } from './helpers/pdf.js'
import { env } from '../src/config/env.js'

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

const cv = (fields = {}) => ({ bytes: makePdf(), name: 'Ada Lovelace CV.pdf', type: 'application/pdf', ...fields })

async function count(table) {
  const { rows } = await app.pool.query(`SELECT count(*)::int AS n FROM ${table}`)
  return rows[0].n
}

// Every file the local driver has stored, as paths below the upload folder.
async function storedFiles() {
  try {
    const entries = await readdir(UPLOADS_DIR, { recursive: true, withFileTypes: true })
    return entries.filter((e) => e.isFile()).map((e) => path.relative(UPLOADS_DIR, path.join(e.parentPath, e.name)))
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

// What each refusal must leave behind: nothing at all.
async function assertNothingStored(before) {
  assert.equal(await count('documents'), 0)
  assert.deepEqual(await storedFiles(), before)
}

test('a PDF is stored, its text extracted, and the document returned', async () => {
  const res = await user.upload('/documents', cv())
  assert.equal(res.status, 201)
  const { id, createdAt, updatedAt, ...rest } = res.body
  assert.ok(Number.isInteger(id) && createdAt && updatedAt)
  assert.deepEqual(rest, {
    kind: 'cv',
    fileName: 'Ada Lovelace CV.pdf',
    sizeBytes: makePdf().length,
    hasFile: true,
    textLength: 'Ada Lovelace\nFrontend developer'.length,
    extractedText: 'Ada Lovelace\nFrontend developer',
  })

  const files = await storedFiles()
  assert.equal(files.length, 1)
  assert.match(files[0].split(path.sep).join('/'), /^users\/\d+\/[0-9a-f-]{36}\.pdf$/, 'a server-made key, not the file name')
})

test('the content decides, not the name or the type the browser sent', async () => {
  const res = await user.upload('/documents', cv({ name: 'holiday.png', type: 'image/png' }))
  assert.equal(res.status, 201)
  assert.equal(res.body.fileName, 'holiday.png')
})

test('the file name is kept for display: non-Latin letters survive, folders are dropped', async () => {
  assert.equal((await user.upload('/documents', cv({ name: 'Lebenslauf_Müller.pdf' }))).body.fileName, 'Lebenslauf_Müller.pdf')
  assert.equal((await user.upload('/documents', cv({ name: 'C:\\fakepath\\cv.pdf' }))).body.fileName, 'cv.pdf')
})

test('a renamed program (cv.pdf, type application/pdf) is refused: 415, nothing stored', async () => {
  const before = await storedFiles()
  const exe = Buffer.concat([Buffer.from('MZ\x90\x00', 'latin1'), Buffer.alloc(200)])
  const res = await user.upload('/documents', cv({ bytes: exe }))
  assert.equal(res.status, 415)
  assert.equal(res.body.error, 'Only PDF files can be uploaded.')
  await assertNothingStored(before)
})

test('over 5 MB is refused with 413, and nothing is stored', async () => {
  const before = await storedFiles()
  const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024)])
  const res = await user.upload('/documents', cv({ bytes: big }))
  assert.equal(res.status, 413)
  assert.equal(res.body.error, 'This file is too big. The limit is 5 MB.')
  await assertNothingStored(before)
})

test('no file, an empty file, or two files: a clear 400', async () => {
  const before = await storedFiles()
  assert.equal((await user.upload('/documents', [])).body.error, 'Choose a PDF file to upload.')
  assert.equal((await user.upload('/documents', cv({ bytes: Buffer.alloc(0) }))).body.error, 'Choose a PDF file to upload.')
  const two = await user.upload('/documents', [cv(), cv()])
  assert.equal(two.status, 400)
  assert.equal(two.body.error, 'Send exactly one PDF file, in the "file" field.')
  await assertNothingStored(before)
})

test('a broken PDF and one with too many pages are explained, and nothing is stored', async () => {
  const before = await storedFiles()
  const broken = await user.upload('/documents', cv({ bytes: Buffer.from('%PDF-1.4 not really a pdf') }))
  assert.equal(broken.status, 400)
  assert.equal(broken.body.error, "We couldn't read this PDF. Try saving it again from your editor.")

  const long = await user.upload('/documents', cv({ bytes: makePdf(Array.from({ length: 21 }, (_, i) => [`Page ${i + 1}`])) }))
  assert.equal(long.status, 400)
  assert.equal(long.body.error, 'This PDF has 21 pages. A CV can have at most 20.')
  await assertNothingStored(before)
})

// The file is stored first, then the row. If the row fails (a dropped
// connection, a refused CHECK), the stored file must go too: otherwise it is
// an orphan holding someone's CV that nothing ever shows or deletes.
test('if saving the row fails after the file was stored, the file is removed and the user gets a 500', async () => {
  const before = await storedFiles()
  await app.pool.query(`
    CREATE FUNCTION refuse_document_insert() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'database refused the row'; END; $$;
    CREATE TRIGGER refuse_document_insert BEFORE INSERT ON documents
      FOR EACH ROW EXECUTE FUNCTION refuse_document_insert();`)
  try {
    const res = await user.upload('/documents', cv())
    assert.equal(res.status, 500)
    await assertNothingStored(before)
  } finally {
    await app.pool.query('DROP TRIGGER refuse_document_insert ON documents; DROP FUNCTION refuse_document_insert();')
  }
})

test('a scanned CV (no text layer) is kept, with empty text the user can fill in', async () => {
  const res = await user.upload('/documents', cv({ bytes: makePdf([[]]) }))
  assert.equal(res.status, 201)
  assert.equal(res.body.extractedText, '')
  assert.equal(res.body.textLength, 0)
})

test('list: newest first, without the text itself; get one: with the text', async () => {
  const first = (await user.upload('/documents', cv({ name: 'first.pdf' }))).body
  const second = (await user.upload('/documents', cv({ name: 'second.pdf' }))).body

  const list = (await user.request('GET', '/documents')).body
  assert.deepEqual(list.map((d) => d.fileName), ['second.pdf', 'first.pdf'])
  assert.equal('extractedText' in list[0], false)
  assert.equal(list[0].textLength, second.textLength)

  const one = (await user.request('GET', `/documents/${first.id}`)).body
  assert.equal(one.extractedText, 'Ada Lovelace\nFrontend developer')
  assert.equal((await user.request('GET', '/documents/abc')).status, 400)
  assert.equal((await user.request('GET', '/documents/999999')).status, 404)
})

test('the text can be corrected, up to 50,000 characters (even in a non-Latin script)', async () => {
  const { id } = (await user.upload('/documents', cv())).body

  const res = await user.request('PATCH', `/documents/${id}`, { extractedText: 'Ada Lovelace\nReact, TypeScript' })
  assert.equal(res.status, 200)
  assert.equal(res.body.extractedText, 'Ada Lovelace\nReact, TypeScript')

  // 50,000 Cyrillic letters are about 100 KB of JSON: above the API's usual 20 KB.
  const long = await user.request('PATCH', `/documents/${id}`, { extractedText: 'ж'.repeat(50_000) })
  assert.equal(long.status, 200)
  assert.equal((await user.request('PATCH', `/documents/${id}`, { extractedText: 'x'.repeat(50_001) })).status, 400)
  assert.equal((await user.request('PATCH', `/documents/${id}`, { extractedText: 42 })).status, 400)
})

test('at most 5 CVs: the 6th is refused before the file is read', async () => {
  for (let i = 0; i < 5; i += 1) assert.equal((await user.upload('/documents', cv())).status, 201)
  const before = await storedFiles()

  const sixth = await user.upload('/documents', cv())
  assert.equal(sixth.status, 409)
  assert.equal(sixth.body.error, 'You can keep up to 5 CVs. Delete one to upload another.')
  assert.deepEqual(await storedFiles(), before)
})

test('a demo visitor cannot upload, and nothing is stored', async () => {
  const visitor = app.client()
  assert.equal((await visitor.request('POST', '/demo')).status, 201)
  const before = await storedFiles()

  const res = await visitor.upload('/documents', cv())
  assert.equal(res.status, 403)
  assert.match(res.body.error, /^Demo accounts can't upload files\./)
  assert.deepEqual(await storedFiles(), before)
})

test('without storage settings (production with no Supabase), uploads are refused with 503', async () => {
  const saved = { ...env }
  Object.assign(env, { storageDriver: 'supabase', supabaseUrl: '', supabaseServiceRoleKey: '' })
  try {
    const res = await user.upload('/documents', cv())
    assert.equal(res.status, 503)
    assert.equal(res.body.error, "CV uploads aren't set up on this server yet.")
  } finally {
    Object.assign(env, saved)
  }
})

test('delete: the row and the file go; a second delete is 404', async () => {
  // reset() empties the database, not the upload folder: compare before/after.
  const before = await storedFiles()
  const { id } = (await user.upload('/documents', cv())).body
  assert.equal((await storedFiles()).length, before.length + 1)

  assert.equal((await user.request('DELETE', `/documents/${id}`)).status, 204)
  assert.equal(await count('documents'), 0)
  assert.deepEqual(await storedFiles(), before)
  assert.equal((await user.request('DELETE', `/documents/${id}`)).status, 404)
})

test('download from the local disk: the PDF itself, as an attachment with its name', async () => {
  const { id } = (await user.upload('/documents', cv({ name: 'Müller CV.pdf' }))).body
  const res = await user.raw('GET', `/documents/${id}/file`)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'application/pdf')
  assert.equal(res.headers.get('content-disposition'), `attachment; filename="Muller CV.pdf"; filename*=UTF-8''M%C3%BCller%20CV.pdf`)
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), makePdf())
})

test('a text-only document has no file to download', async () => {
  const { rows } = await app.pool.query(
    `INSERT INTO documents (user_id, extracted_text) SELECT id, 'Sample CV' FROM users LIMIT 1 RETURNING id`,
  )
  const res = await user.raw('GET', `/documents/${rows[0].id}/file`)
  assert.equal(res.status, 404)
  assert.equal((await res.json()).error, 'This CV has no file, only text.')
})

// Supabase: the browser is sent to a link that works for 60 seconds, so the
// bucket can stay private. A fake Storage server stands in for Supabase.
test('download with Supabase: a redirect to a 60-second signed link named after the file', async () => {
  const signRequests = []
  const fake = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      signRequests.push({ url: req.url, body })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ signedURL: '/object/sign/cvs/key.pdf?token=t0k3n' }))
    })
  })
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve))
  const fakeUrl = `http://127.0.0.1:${fake.address().port}`

  const { rows } = await app.pool.query(
    `INSERT INTO documents (user_id, file_name, size_bytes, storage_key)
     SELECT id, 'cv.pdf', 100, 'users/1/key.pdf' FROM users LIMIT 1 RETURNING id`,
  )
  const saved = { ...env }
  Object.assign(env, { storageDriver: 'supabase', supabaseUrl: fakeUrl, supabaseServiceRoleKey: 'k', supabaseStorageBucket: 'cvs' })
  try {
    const res = await user.raw('GET', `/documents/${rows[0].id}/file`)
    assert.equal(res.status, 302)
    assert.equal(res.headers.get('location'), `${fakeUrl}/storage/v1/object/sign/cvs/key.pdf?token=t0k3n&download=cv.pdf`)
    assert.deepEqual(signRequests, [{ url: '/storage/v1/object/sign/cvs/users/1/key.pdf', body: '{"expiresIn":60}' }])
  } finally {
    Object.assign(env, saved)
    await new Promise((resolve) => fake.close(resolve))
  }
})
