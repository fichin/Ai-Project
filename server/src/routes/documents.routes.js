import { Router } from 'express'
import multer from 'multer'
import {
  countDocumentsByUser,
  createDocument,
  deleteDocumentForUser,
  getDocumentForUser,
  listDocumentsByUser,
  updateDocumentText,
} from '../db/documentsRepository.js'
import { getStorage, newStorageKey } from '../services/storage/index.js'
import { PdfError, extractPdfText, looksLikePdf } from '../services/documents/pdfText.js'
import {
  MAX_CV_FILE_BYTES,
  MAX_CV_TEXT_LENGTH,
  MAX_DOCUMENTS_PER_USER,
  SIGNED_DOWNLOAD_SECONDS,
} from '../config/limits.js'
import { logger } from '../lib/logger.js'
import { reportError } from '../lib/sentry.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const router = Router()

// In memory: the file is at most 5 MB, and it goes straight to storage.
// One file, no other fields; utf8 so a name like "Lebenslauf_Müller.pdf"
// survives (busboy's default would garble it).
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CV_FILE_BYTES, files: 1, fields: 0 },
  defParamCharset: 'utf8',
})

const NOT_FOUND = { error: 'Document not found.' }

function parseId(param) {
  const id = Number(param)
  return Number.isInteger(id) && id > 0 ? id : null
}

// For display only, never a path: no folders (some browsers send a full
// path), no control characters, at most 255 characters.
function displayName(original) {
  const name = String(original ?? '')
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 255)
  return name || 'cv.pdf'
}

// Both forms, so every browser saves the right name: an ASCII fallback, and
// the exact name in UTF-8 (RFC 5987), which current browsers prefer. Header
// values are sent as Latin-1, so a raw "ü" would arrive garbled.
function attachmentHeader(fileName) {
  const ascii = fileName.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '').trim() || 'cv.pdf'
  const utf8 = encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`
}

function toDocumentDto(row) {
  const dto = {
    id: row.id,
    kind: row.kind,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    hasFile: row.has_file,
    textLength: row.text_length,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
  if (row.extracted_text !== undefined) dto.extractedText = row.extracted_text
  return dto
}

// Everything that can refuse an upload without reading it runs first, so
// nobody can make the server read 5 MB just to be told no.
const checkCanUpload = asyncHandler(async (req, res, next) => {
  req.storage = getStorage()
  if (!req.storage) {
    return res.status(503).json({ error: "CV uploads aren't set up on this server yet." })
  }
  if (req.user.is_demo) {
    return res.status(403).json({
      error: "Demo accounts can't upload files. Create a free account to upload your own CV; the sample CV shows how it works.",
    })
  }
  if ((await countDocumentsByUser(req.user.id)) >= MAX_DOCUMENTS_PER_USER) {
    return res.status(409).json({ error: `You can keep up to ${MAX_DOCUMENTS_PER_USER} CVs. Delete one to upload another.` })
  }
  next()
})

function readOneFile(req, res, next) {
  upload.single('file')(req, res, (error) => {
    if (!error) return next()
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'This file is too big. The limit is 5 MB.' })
    }
    if (error instanceof multer.MulterError) {
      return res.status(400).json({ error: 'Send exactly one PDF file, in the "file" field.' })
    }
    next(error)
  })
}

router.get(
  '/documents',
  asyncHandler(async (req, res) => {
    const rows = await listDocumentsByUser(req.user.id)
    res.json(rows.map(toDocumentDto))
  }),
)

router.post(
  '/documents',
  checkCanUpload,
  readOneFile,
  asyncHandler(async (req, res) => {
    const file = req.file
    if (!file || file.size === 0) {
      return res.status(400).json({ error: 'Choose a PDF file to upload.' })
    }
    // The content decides, never the name or the type the browser reported.
    if (!looksLikePdf(file.buffer)) {
      return res.status(415).json({ error: 'Only PDF files can be uploaded.' })
    }

    let extractedText
    try {
      extractedText = await extractPdfText(file.buffer)
    } catch (error) {
      if (error instanceof PdfError) return res.status(400).json({ error: error.message })
      throw error
    }

    const storageKey = newStorageKey(req.user.id)
    await req.storage.put(storageKey, file.buffer, 'application/pdf')
    let document
    try {
      document = await createDocument(req.user.id, {
        fileName: displayName(file.originalname),
        sizeBytes: file.size,
        storageKey,
        extractedText,
      })
    } catch (error) {
      // The file is stored but its row isn't: remove the file, or it stays in
      // the bucket holding someone's CV with nothing pointing at it. If that
      // fails too, report the key so it can be cleaned up by hand. Either way
      // the original error goes on (the user gets the 500).
      try {
        await req.storage.remove(storageKey)
      } catch (removeError) {
        logger.error({ err: removeError, storageKey }, 'stored file not removed after its document insert failed')
        reportError(removeError, { storageKey })
      }
      throw error
    }
    res.status(201).json(toDocumentDto(document))
  }),
)

router.get(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'Invalid document id.' })
    const document = await getDocumentForUser(id, req.user.id)
    if (!document) return res.status(404).json(NOT_FOUND)
    res.json(toDocumentDto(document))
  }),
)

// Fixing what the extraction got wrong, or pasting the text of a scanned CV.
router.patch(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'Invalid document id.' })
    const { extractedText } = req.body ?? {}
    if (typeof extractedText !== 'string') {
      return res.status(400).json({ error: '"extractedText" must be a string.' })
    }
    if (extractedText.length > MAX_CV_TEXT_LENGTH) {
      return res.status(400).json({ error: `"extractedText" must be at most ${MAX_CV_TEXT_LENGTH} characters.` })
    }
    const document = await updateDocumentText(id, req.user.id, extractedText)
    if (!document) return res.status(404).json(NOT_FOUND)
    res.json(toDocumentDto(document))
  }),
)

// The row goes first: the user never sees a CV whose file is already gone.
// If removing the file then fails, it is an orphan in the bucket: logged and
// reported (with its key) so it can be cleaned up, but the delete stands.
router.delete(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'Invalid document id.' })
    const storageKey = await deleteDocumentForUser(id, req.user.id)
    if (storageKey === undefined) return res.status(404).json(NOT_FOUND)

    if (storageKey) {
      try {
        await getStorage()?.remove(storageKey)
      } catch (error) {
        logger.error({ err: error, storageKey }, 'stored file not removed after its document was deleted')
        reportError(error, { storageKey })
      }
    }
    res.status(204).end()
  }),
)

// Supabase: a redirect to a link that works for 60 seconds, so the bucket
// stays private. Local disk (development): the file itself. Always as a
// download, never shown inline under the API's address.
router.get(
  '/documents/:id/file',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'Invalid document id.' })
    const document = await getDocumentForUser(id, req.user.id)
    if (!document) return res.status(404).json(NOT_FOUND)
    if (!document.storage_key) return res.status(404).json({ error: 'This CV has no file, only text.' })

    const storage = getStorage()
    if (!storage) return res.status(503).json({ error: "CV downloads aren't set up on this server yet." })
    if (storage.createSignedUrl) {
      const url = await storage.createSignedUrl(document.storage_key, SIGNED_DOWNLOAD_SECONDS, {
        downloadAs: document.file_name,
      })
      return res.redirect(302, url)
    }
    const bytes = await storage.read(document.storage_key)
    res.set('Content-Disposition', attachmentHeader(document.file_name))
    res.type('application/pdf').send(bytes)
  }),
)

export default router
