// Supabase Storage through its REST API: three calls, so no SDK. The bucket
// is private; the browser only ever gets a short-lived signed link.
export class StorageError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'StorageError'
    this.status = status
  }
}

// Keys are made by the server (users/<id>/<uuid>.pdf); each part is encoded
// anyway so a slash can only ever mean "folder".
function encodeKey(key) {
  return key.split('/').map(encodeURIComponent).join('/')
}

export function createSupabaseStorage({ url, serviceRoleKey, bucket, fetchImpl = fetch }) {
  const base = `${url}/storage/v1`
  const headers = { Authorization: `Bearer ${serviceRoleKey}`, apikey: serviceRoleKey }

  // Supabase's error text, never the request (it carries the key).
  async function fail(response, action) {
    let detail = ''
    try {
      detail = (await response.json())?.message ?? ''
    } catch {
      // Not JSON: the status alone will do.
    }
    throw new StorageError(`Storage ${action} failed (${response.status})${detail ? `: ${detail}` : ''}`, response.status)
  }

  return {
    name: 'supabase',
    async put(key, bytes, contentType) {
      const response = await fetchImpl(`${base}/object/${bucket}/${encodeKey(key)}`, {
        method: 'POST',
        // x-upsert false: never overwrite an existing file.
        headers: { ...headers, 'Content-Type': contentType, 'x-upsert': 'false' },
        body: bytes,
      })
      if (!response.ok) await fail(response, 'upload')
    },
    // Already gone counts as done: deleting twice must not fail.
    async remove(key) {
      const response = await fetchImpl(`${base}/object/${bucket}/${encodeKey(key)}`, { method: 'DELETE', headers })
      if (!response.ok && response.status !== 404) await fail(response, 'delete')
    },
    // expiresInSeconds: Supabase counts in seconds. downloadAs makes the
    // browser save the file under that name instead of showing it.
    async createSignedUrl(key, expiresInSeconds, { downloadAs } = {}) {
      const response = await fetchImpl(`${base}/object/sign/${bucket}/${encodeKey(key)}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: expiresInSeconds }),
      })
      if (!response.ok) await fail(response, 'signed link')
      const { signedURL } = await response.json()
      const download = downloadAs ? `&download=${encodeURIComponent(downloadAs)}` : ''
      return `${base}${signedURL}${download}`
    },
  }
}
