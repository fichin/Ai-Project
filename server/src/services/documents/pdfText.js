import { extractText, getDocumentProxy } from 'unpdf'
import { MAX_CV_PAGES, MAX_CV_TEXT_LENGTH } from '../../config/limits.js'

export class PdfError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PdfError'
  }
}

// The first bytes of every PDF. The file name and the type the browser
// reports are chosen by the sender, so only the content itself counts.
export function looksLikePdf(bytes) {
  return bytes.length >= 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-'
}

// The text of a PDF, tidied up. A scanned CV (images, no text layer) gives
// '': not an error, the user can paste the text instead.
export async function extractPdfText(bytes) {
  let pdf
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 })
  } catch {
    throw new PdfError("We couldn't read this PDF. Try saving it again from your editor.")
  }
  try {
    // A CV is a few pages; a huge file is either a mistake or a way to make
    // the server work hard.
    if (pdf.numPages > MAX_CV_PAGES) {
      throw new PdfError(`This PDF has ${pdf.numPages} pages. A CV can have at most ${MAX_CV_PAGES}.`)
    }
    const { text } = await extractText(pdf, { mergePages: true })
    return text
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, MAX_CV_TEXT_LENGTH)
  } finally {
    // Frees everything pdf.js holds for this file (unpdf's document has no
    // destroy() of its own; its loading task does).
    await pdf.loadingTask.destroy()
  }
}
