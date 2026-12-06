import { API_BASE_URL, apiRequest } from '../../lib/apiClient'

export const DOCUMENTS_QUERY_KEY = ['documents']
// The same limits the server enforces (server/src/config/limits.js). The
// browser checks first only to answer faster; the server still decides.
export const MAX_CV_BYTES = 5 * 1024 * 1024
export const MAX_DOCUMENTS = 5
export const MAX_CV_TEXT = 50_000

export function fetchDocuments(options) {
  return apiRequest('/api/documents', options)
}

export function fetchDocument(id, options) {
  return apiRequest(`/api/documents/${id}`, options)
}

export function updateDocumentTextRequest(id, extractedText) {
  return apiRequest(`/api/documents/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ extractedText }),
  })
}

export function deleteDocumentRequest(id) {
  return apiRequest(`/api/documents/${id}`, { method: 'DELETE' })
}

export function documentFileUrl(id) {
  return `${API_BASE_URL}/api/documents/${id}/file`
}

// XMLHttpRequest, not fetch: fetch can't report upload progress. Errors look
// like apiRequest's (message from the server, .status), and an abort rejects
// with an AbortError like fetch does.
export function uploadCvRequest(file, { onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE_URL}/api/documents`)
    // Sends the session cookie when the API is on another origin (development).
    xhr.withCredentials = true

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100))
    }
    xhr.onload = () => {
      let data = null
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null
      } catch {
        // Not JSON (a proxy's error page): the generic message below.
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data)
      const error = new Error(data?.error || 'The upload failed. Please try again.')
      error.status = xhr.status
      reject(error)
    }
    xhr.onerror = () => reject(new Error("Couldn't reach the server. Check your connection and try again."))
    xhr.onabort = () => reject(new DOMException('The upload was cancelled.', 'AbortError'))
    signal?.addEventListener('abort', () => xhr.abort())

    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
}
