import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import CvDropzone from './CvDropzone'

const pdf = (name = 'cv.pdf', size = 20) => new File([new Uint8Array(size)], name, { type: 'application/pdf' })

// An upload we finish by hand, keeping the progress callback and the signal.
function manualUpload() {
  const calls = []
  const upload = vi.fn((file, options) => {
    let resolve
    let reject
    const promise = new Promise((res, rej) => {
      resolve = res
      reject = rej
    })
    options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')))
    calls.push({ file, options, resolve, reject })
    return promise
  })
  return { upload, calls }
}

function choose(file) {
  fireEvent.change(screen.getByLabelText('Choose a PDF'), { target: { files: [file] } })
}

describe('CvDropzone', () => {
  it('the file button is a real, labelled file input that takes PDFs', () => {
    render(<CvDropzone upload={vi.fn()} />)
    const input = screen.getByLabelText('Choose a PDF')
    expect(input).toHaveAttribute('type', 'file')
    expect(input).toHaveAttribute('accept', 'application/pdf,.pdf')
  })

  it('choosing a PDF uploads it, shows the progress, then reports the new document', async () => {
    const { upload, calls } = manualUpload()
    const onUploaded = vi.fn()
    render(<CvDropzone upload={upload} onUploaded={onUploaded} />)

    choose(pdf('Ada CV.pdf'))
    expect(upload).toHaveBeenCalledTimes(1)
    expect(calls[0].file.name).toBe('Ada CV.pdf')

    act(() => calls[0].options.onProgress(40))
    const bar = screen.getByRole('progressbar', { name: 'Uploading Ada CV.pdf' })
    expect(bar).toHaveAttribute('value', '40')

    await act(async () => calls[0].resolve({ id: 1, fileName: 'Ada CV.pdf' }))
    expect(onUploaded).toHaveBeenCalledWith({ id: 1, fileName: 'Ada CV.pdf' })
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  // A browser only allows a drop where dragenter AND dragover were cancelled
  // (preventDefault); otherwise it opens the PDF itself and leaves the app.
  // fireEvent returns false when a handler cancelled the event.
  it('the zone accepts a dragged file: dragenter and dragover are both cancelled', () => {
    render(<CvDropzone upload={vi.fn()} />)
    const zone = screen.getByText('Drop your CV here')
    const files = { dataTransfer: { types: ['Files'], files: [] } }
    expect(fireEvent.dragEnter(zone, files)).toBe(false)
    expect(fireEvent.dragOver(zone, files)).toBe(false)
  })

  it('a file dropped next to the zone is ignored, so the browser does not open it and leave the app', () => {
    const upload = vi.fn()
    render(<CvDropzone upload={upload} />)
    const files = { dataTransfer: { types: ['Files'], files: [pdf()] } }
    expect(fireEvent.dragOver(document.body, files)).toBe(false)
    expect(fireEvent.drop(document.body, files)).toBe(false)
    expect(upload).not.toHaveBeenCalled()
  })

  it('dragging text or a link elsewhere on the page is left alone', () => {
    render(<CvDropzone upload={vi.fn()} />)
    expect(fireEvent.dragOver(document.body, { dataTransfer: { types: ['text/plain'], files: [] } })).toBe(true)
  })

  it('dropping a PDF on the zone uploads it too', () => {
    const { upload } = manualUpload()
    render(<CvDropzone upload={upload} />)
    fireEvent.drop(screen.getByText('Drop your CV here'), { dataTransfer: { files: [pdf('dropped.pdf')] } })
    expect(upload.mock.calls[0][0].name).toBe('dropped.pdf')
  })

  it('a file that is not a PDF, too big or empty is explained at once, and not sent', () => {
    const upload = vi.fn()
    render(<CvDropzone upload={upload} />)

    choose(new File(['hello'], 'notes.txt', { type: 'text/plain' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Only PDF files can be uploaded.')

    choose(pdf('big.pdf', 5 * 1024 * 1024 + 1))
    expect(screen.getByRole('alert')).toHaveTextContent('This file is too big. The limit is 5 MB.')

    choose(pdf('empty.pdf', 0))
    expect(screen.getByRole('alert')).toHaveTextContent('This file is empty.')
    expect(upload).not.toHaveBeenCalled()
  })

  it("the server's refusal is shown, and the same file can be tried again", async () => {
    const { upload, calls } = manualUpload()
    render(<CvDropzone upload={upload} />)
    choose(pdf())
    await act(async () => calls[0].reject(new Error('Only PDF files can be uploaded.')))
    expect(screen.getByRole('alert')).toHaveTextContent('Only PDF files can be uploaded.')

    choose(pdf())
    expect(upload).toHaveBeenCalledTimes(2)
  })

  it('Cancel stops the upload quietly: no error, back to the start', async () => {
    const { upload, calls } = manualUpload()
    render(<CvDropzone upload={upload} />)
    choose(pdf())

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancel upload' })))
    expect(calls[0].options.signal.aborted).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('Choose a PDF')).toBeInTheDocument()
  })

  it('when disabled (5 CVs), nothing can be chosen or dropped', () => {
    const upload = vi.fn()
    render(<CvDropzone upload={upload} disabled />)
    expect(screen.getByLabelText('Choose a PDF')).toBeDisabled()
    fireEvent.drop(screen.getByText('Drop your CV here'), { dataTransfer: { files: [pdf()] } })
    expect(upload).not.toHaveBeenCalled()
  })
})
