import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadCvRequest } from './cvApi'

// A stand-in for XMLHttpRequest that records what the code does and lets the
// test play the server: progress, an answer, a network failure.
class FakeXhr {
  static last = null
  constructor() {
    this.upload = {}
    this.headers = {}
    FakeXhr.last = this
  }
  open(method, url) {
    Object.assign(this, { method, url })
  }
  send(body) {
    this.body = body
  }
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  respond(status, json) {
    Object.assign(this, { status, responseText: json === undefined ? '' : JSON.stringify(json) })
    this.onload?.()
  }
}

const file = () => new File(['%PDF-1.4 test'], 'cv.pdf', { type: 'application/pdf' })

describe('uploadCvRequest', () => {
  beforeEach(() => vi.stubGlobal('XMLHttpRequest', FakeXhr))
  afterEach(() => vi.unstubAllGlobals())

  it('posts the file as form data, with the session cookie, and resolves with the document', async () => {
    const promise = uploadCvRequest(file())
    const xhr = FakeXhr.last
    expect(xhr.method).toBe('POST')
    expect(xhr.url).toMatch(/\/api\/documents$/)
    expect(xhr.withCredentials).toBe(true)
    expect(xhr.body.get('file').name).toBe('cv.pdf')

    xhr.respond(201, { id: 1, fileName: 'cv.pdf' })
    await expect(promise).resolves.toEqual({ id: 1, fileName: 'cv.pdf' })
  })

  it('reports progress in whole percent', () => {
    const onProgress = vi.fn()
    uploadCvRequest(file(), { onProgress })
    FakeXhr.last.upload.onprogress({ lengthComputable: true, loaded: 1, total: 3 })
    FakeXhr.last.upload.onprogress({ lengthComputable: false })
    expect(onProgress.mock.calls).toEqual([[33]])
  })

  it("a refusal rejects with the server's message and status", async () => {
    const promise = uploadCvRequest(file())
    FakeXhr.last.respond(413, { error: 'This file is too big. The limit is 5 MB.' })
    await expect(promise).rejects.toMatchObject({ message: 'This file is too big. The limit is 5 MB.', status: 413 })
  })

  it('a reply that is not JSON, or no connection at all, gives a plain message', async () => {
    const promise = uploadCvRequest(file())
    FakeXhr.last.status = 502
    FakeXhr.last.responseText = '<html>Bad gateway</html>'
    FakeXhr.last.onload()
    await expect(promise).rejects.toMatchObject({ message: 'The upload failed. Please try again.', status: 502 })

    const offline = uploadCvRequest(file())
    FakeXhr.last.onerror()
    await expect(offline).rejects.toThrow("Couldn't reach the server.")
  })

  it('cancelling aborts the request and rejects with an AbortError, like fetch', async () => {
    const controller = new AbortController()
    const promise = uploadCvRequest(file(), { signal: controller.signal })
    controller.abort()
    expect(FakeXhr.last.aborted).toBe(true)
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
  })
})
