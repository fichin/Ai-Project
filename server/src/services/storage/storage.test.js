// The storage drivers. The Supabase one talks to a fake Storage server on
// localhost, so no test ever reaches the real Supabase.
import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createLocalStorage } from './localStorage.js'
import { StorageError, createSupabaseStorage } from './supabaseStorage.js'
import { getStorage, newStorageKey } from './index.js'

const PDF = Buffer.from('%PDF-1.4 fake test bytes')

describe('local driver', () => {
  let rootDir
  let storage

  before(async () => {
    rootDir = await mkdtemp(path.join(tmpdir(), 'storage-test-'))
    storage = createLocalStorage({ rootDir })
  })
  after(() => rm(rootDir, { recursive: true, force: true }))

  test('put, read back, remove; folders are created as needed', async () => {
    await storage.put('users/1/a.pdf', PDF, 'application/pdf')
    assert.deepEqual(await storage.read('users/1/a.pdf'), PDF)
    await storage.remove('users/1/a.pdf')
    await assert.rejects(storage.read('users/1/a.pdf'), { code: 'ENOENT' })
  })

  test('never overwrites an existing file', async () => {
    await storage.put('users/1/b.pdf', PDF, 'application/pdf')
    await assert.rejects(storage.put('users/1/b.pdf', Buffer.from('other'), 'application/pdf'), { code: 'EEXIST' })
    assert.deepEqual(await storage.read('users/1/b.pdf'), PDF)
  })

  test('removing a file that is already gone is fine', async () => {
    await storage.remove('users/1/never-existed.pdf')
  })

  // A text check like startsWith(root) would accept <root>-evil: same
  // letters at the start, a different folder.
  test('a sibling folder whose name starts like the root is outside too', async () => {
    const sibling = `../${path.basename(rootDir)}-evil/x.pdf`
    await assert.rejects(storage.put(sibling, PDF, 'application/pdf'), /escapes the storage folder/)
    assert.equal((await readdir(path.dirname(rootDir))).includes(`${path.basename(rootDir)}-evil`), false)
  })

  test('a key that resolves to the storage folder itself is refused', async () => {
    for (const key of ['', '.', 'users/..']) {
      await assert.rejects(storage.read(key), /escapes the storage folder/, JSON.stringify(key))
    }
  })

  test('a file name that merely starts with two dots is fine', async () => {
    await storage.put('users/1/..notes.pdf', PDF, 'application/pdf')
    assert.deepEqual(await storage.read('users/1/..notes.pdf'), PDF)
  })

  test('a key can never leave the storage folder', async () => {
    await assert.rejects(storage.put('../outside.pdf', PDF, 'application/pdf'), /escapes the storage folder/)
    await assert.rejects(storage.read('users/../../etc/passwd'), /escapes the storage folder/)
    assert.equal((await readdir(path.dirname(rootDir))).includes('outside.pdf'), false)
  })
})

describe('Supabase driver', () => {
  let server
  let url
  const requests = []
  let nextResponse = null

  before(async () => {
    server = createServer((req, res) => {
      const chunks = []
      req.on('data', (chunk) => chunks.push(chunk))
      req.on('end', () => {
        requests.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) })
        const { status = 200, body = { Key: 'ok' } } = nextResponse ?? {}
        nextResponse = null
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(body))
      })
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${server.address().port}`
  })
  after(() => new Promise((resolve) => server.close(resolve)))

  const storage = () => createSupabaseStorage({ url, serviceRoleKey: 'service-role-test-key', bucket: 'cvs' })
  const last = () => requests.at(-1)

  test('upload: POST to the bucket path, with the key, the type, and no overwrite', async () => {
    await storage().put('users/7/abc.pdf', PDF, 'application/pdf')
    assert.equal(last().method, 'POST')
    assert.equal(last().url, '/storage/v1/object/cvs/users/7/abc.pdf')
    assert.equal(last().headers.authorization, 'Bearer service-role-test-key')
    assert.equal(last().headers.apikey, 'service-role-test-key')
    assert.equal(last().headers['content-type'], 'application/pdf')
    assert.equal(last().headers['x-upsert'], 'false')
    assert.deepEqual(last().body, PDF)
  })

  test('a refused upload throws with the status and Supabase’s message, never the key', async () => {
    nextResponse = { status: 413, body: { message: 'Payload too large' } }
    await assert.rejects(storage().put('users/7/big.pdf', PDF, 'application/pdf'), (error) => {
      assert.ok(error instanceof StorageError)
      assert.equal(error.status, 413)
      assert.equal(error.message, 'Storage upload failed (413): Payload too large')
      assert.doesNotMatch(error.message, /service-role-test-key/)
      return true
    })
  })

  test('delete: DELETE the object; already gone (404) counts as done', async () => {
    await storage().remove('users/7/abc.pdf')
    assert.equal(last().method, 'DELETE')
    assert.equal(last().url, '/storage/v1/object/cvs/users/7/abc.pdf')

    nextResponse = { status: 404, body: { message: 'Object not found' } }
    await storage().remove('users/7/abc.pdf')

    nextResponse = { status: 500, body: { message: 'boom' } }
    await assert.rejects(storage().remove('users/7/abc.pdf'), { status: 500 })
  })

  test('signed link: asks for it in seconds and returns a full URL', async () => {
    nextResponse = { body: { signedURL: '/object/sign/cvs/users/7/abc.pdf?token=t0k3n' } }
    const link = await storage().createSignedUrl('users/7/abc.pdf', 60)
    assert.equal(last().url, '/storage/v1/object/sign/cvs/users/7/abc.pdf')
    assert.deepEqual(JSON.parse(last().body.toString()), { expiresIn: 60 })
    assert.equal(link, `${url}/storage/v1/object/sign/cvs/users/7/abc.pdf?token=t0k3n`)

    nextResponse = { body: { signedURL: '/object/sign/cvs/users/7/abc.pdf?token=t0k3n' } }
    const named = await storage().createSignedUrl('users/7/abc.pdf', 60, { downloadAs: 'Müller CV.pdf' })
    assert.equal(named, `${url}/storage/v1/object/sign/cvs/users/7/abc.pdf?token=t0k3n&download=M%C3%BCller%20CV.pdf`)
  })

  test('each part of a key is encoded, so a slash can only mean "folder"', async () => {
    await storage().put('users/7/a b#c.pdf', PDF, 'application/pdf')
    assert.equal(last().url, '/storage/v1/object/cvs/users/7/a%20b%23c.pdf')
  })
})

describe('choosing a driver', () => {
  const supabase = { supabaseUrl: 'https://x.supabase.co', supabaseServiceRoleKey: 'k', supabaseStorageBucket: 'cvs' }

  test('development uses the local disk by default', () => {
    assert.equal(getStorage({ nodeEnv: 'development', storageDriver: '', localStorageDir: tmpdir() }).name, 'local')
  })

  test('STORAGE_DRIVER=supabase with full settings uses Supabase, in any environment', () => {
    assert.equal(getStorage({ nodeEnv: 'production', storageDriver: 'supabase', ...supabase }).name, 'supabase')
    assert.equal(getStorage({ nodeEnv: 'development', storageDriver: 'supabase', ...supabase }).name, 'supabase')
  })

  // Render's disk is wiped on every deploy: better to refuse uploads than to
  // lose them quietly.
  test('production never falls back to the local disk', () => {
    assert.equal(getStorage({ nodeEnv: 'production', storageDriver: '', localStorageDir: tmpdir() }), null)
    assert.equal(getStorage({ nodeEnv: 'production', storageDriver: 'supabase', ...supabase, supabaseServiceRoleKey: '' }), null)
  })

  test('keys are made by the server: inside the owner’s folder, unique', () => {
    const a = newStorageKey(42)
    assert.match(a, /^users\/42\/[0-9a-f-]{36}\.pdf$/)
    assert.notEqual(a, newStorageKey(42))
  })
})
