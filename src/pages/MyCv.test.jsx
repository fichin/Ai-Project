import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MyCv from './MyCv'
import { ToastProvider } from '../components/toast/ToastProvider'
import {
  deleteDocumentRequest,
  fetchDocument,
  fetchDocuments,
  updateDocumentTextRequest,
  uploadCvRequest,
} from '../components/cv/cvApi'
import { useAuth } from '../context/useAuth'

vi.mock('../context/useAuth')
vi.mock('../components/cv/cvApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchDocuments: vi.fn(),
  fetchDocument: vi.fn(),
  updateDocumentTextRequest: vi.fn(),
  deleteDocumentRequest: vi.fn(),
  uploadCvRequest: vi.fn(),
}))

// The full text each CV id has in these tests (what GET /documents/:id sends).
const texts = { 1: 'Ada Lovelace\nFrontend developer', 2: 'Second CV text', 3: '', 9: 'New CV text' }

function cvDocument(id, fields = {}) {
  return {
    id,
    kind: 'cv',
    fileName: `cv-${id}.pdf`,
    sizeBytes: 120 * 1024,
    hasFile: true,
    textLength: 2400,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    ...fields,
  }
}

function renderPage({ isDemo = false } = {}) {
  useAuth.mockReturnValue({ user: { id: 1, name: 'Ada', isDemo } })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>
          <MyCv />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
}

describe('My CV page', () => {
  beforeEach(() => {
    fetchDocuments.mockReset()
    uploadCvRequest.mockReset()
    updateDocumentTextRequest.mockReset()
    deleteDocumentRequest.mockReset()
    fetchDocument.mockReset()
    fetchDocument.mockImplementation(async (id) => cvDocument(id, { extractedText: texts[id] ?? '' }))
  })

  it('lists your CVs, newest first, with size, text length and date', async () => {
    fetchDocuments.mockResolvedValue([cvDocument(2), cvDocument(1, { sizeBytes: 2.5 * 1024 * 1024, textLength: 0 })])
    renderPage()

    expect(await screen.findByRole('heading', { level: 1, name: 'My CV' })).toBeInTheDocument()
    const items = within(await screen.findByRole('list', { name: 'Your CVs' })).getAllByRole('listitem')
    expect(items.map((item) => item.querySelector('.cv-list-name').textContent)).toEqual(['cv-2.pdf', 'cv-1.pdf'])
    // Numbers in the visitor's own format (2,400 or 2 400), so built the same way here.
    expect(items[0]).toHaveTextContent(`120 KB · ${(2400).toLocaleString()} characters of text`)
    expect(items[1]).toHaveTextContent('2.5 MB · 0 characters of text')
    expect(screen.getByText('2 of 5')).toBeInTheDocument()
  })

  it('a new upload goes to the top of the list, with a toast that says what was found', async () => {
    fetchDocuments.mockResolvedValue([cvDocument(1)])
    uploadCvRequest.mockResolvedValue(cvDocument(9, { fileName: 'new.pdf', textLength: 1800 }))
    renderPage()
    await screen.findByText('cv-1.pdf')

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Choose a PDF'), {
        target: { files: [new File(['%PDF-'], 'new.pdf', { type: 'application/pdf' })] },
      })
    })

    const names = () => [...document.querySelectorAll('.cv-list-name')].map((n) => n.textContent)
    await waitFor(() => expect(names()).toEqual(['new.pdf', 'cv-1.pdf']))
    expect(screen.getByText(`Uploaded new.pdf. We found ${(1800).toLocaleString()} characters of text.`)).toBeInTheDocument()
  })

  it('a scan with no text gets a toast that says so', async () => {
    fetchDocuments.mockResolvedValue([])
    uploadCvRequest.mockResolvedValue(cvDocument(3, { fileName: 'scan.pdf', textLength: 0 }))
    renderPage()
    await screen.findByText('Drop your CV here')

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Choose a PDF'), {
        target: { files: [new File(['%PDF-'], 'scan.pdf', { type: 'application/pdf' })] },
      })
    })
    expect(screen.getByText("Uploaded scan.pdf, but we found no text in it (maybe it's a scan).")).toBeInTheDocument()
  })

  it('with 5 CVs the dropzone is off and says why', async () => {
    fetchDocuments.mockResolvedValue([1, 2, 3, 4, 5].map((id) => cvDocument(id)))
    renderPage()
    expect(await screen.findByText('You have 5 CVs, the most you can keep. Delete one to upload another.')).toBeInTheDocument()
    expect(screen.getByLabelText('Choose a PDF')).toBeDisabled()
  })

  it('a demo visitor sees why there is no upload, and the sample CV', async () => {
    fetchDocuments.mockResolvedValue([cvDocument(1, { fileName: null, hasFile: false, sizeBytes: null })])
    renderPage({ isDemo: true })
    expect(await screen.findByText(/Demo accounts can't upload files\./)).toBeInTheDocument()
    expect(screen.queryByLabelText('Choose a PDF')).toBeNull()
    expect(screen.getByText('Sample CV (text only)')).toBeInTheDocument()
  })

  // An older demo account, or one that deleted its sample: there is nothing
  // "below" to point at.
  it('a demo visitor without a sample CV is not told to look at one', async () => {
    fetchDocuments.mockResolvedValue([])
    renderPage({ isDemo: true })
    const notice = await screen.findByText(/Demo accounts can't upload files\./)
    expect(notice).toHaveTextContent("Demo accounts can't upload files. Create a free account to upload your own CV.")
    expect(notice).not.toHaveTextContent(/sample CV below/)
    expect(screen.queryByLabelText('Choose a PDF')).toBeNull()
  })

  it('a failed load shows the error with Retry', async () => {
    fetchDocuments.mockRejectedValueOnce(new Error("Couldn't reach the server.")).mockResolvedValueOnce([])
    renderPage()
    expect(await screen.findByText("Couldn't reach the server.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Drop your CV here')).toBeInTheDocument()
  })

  describe('reading and correcting the text', () => {
    it('the newest CV opens below the list; choosing another opens that one', async () => {
      fetchDocuments.mockResolvedValue([cvDocument(2), cvDocument(1)])
      renderPage()

      expect(await screen.findByRole('heading', { name: 'Text of cv-2.pdf' })).toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'CV text' })).toHaveValue('Second CV text')
      expect(screen.getByRole('button', { name: 'cv-2.pdf' })).toHaveAttribute('aria-current', 'true')

      fireEvent.click(screen.getByRole('button', { name: 'cv-1.pdf' }))
      expect(await screen.findByRole('heading', { name: 'Text of cv-1.pdf' })).toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'CV text' })).toHaveValue('Ada Lovelace\nFrontend developer')
    })

    it('a scan with no text says so and invites pasting the text instead', async () => {
      fetchDocuments.mockResolvedValue([cvDocument(3, { textLength: 0 })])
      renderPage()
      expect(
        await screen.findByText('We found no text in this PDF. It may be a scan (a picture of the page). Paste your CV text below instead.'),
      ).toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'CV text' })).toHaveValue('')
    })

    it('Save is only active after a change; saving updates the text, the list and confirms it', async () => {
      fetchDocuments.mockResolvedValue([cvDocument(1)])
      updateDocumentTextRequest.mockImplementation(async (id, text) =>
        cvDocument(id, { extractedText: text, textLength: text.length }),
      )
      renderPage()
      const box = await screen.findByRole('textbox', { name: 'CV text' })
      const save = screen.getByRole('button', { name: 'Save text' })
      expect(save).toBeDisabled()

      fireEvent.change(box, { target: { value: 'Ada Lovelace\nReact, TypeScript' } })
      expect(screen.getByText(/unsaved changes/)).toBeInTheDocument()
      expect(save).toBeEnabled()
      await act(async () => fireEvent.click(save))

      expect(updateDocumentTextRequest).toHaveBeenCalledWith(1, 'Ada Lovelace\nReact, TypeScript')
      expect(await screen.findByText('Saved the text of cv-1.pdf.')).toBeInTheDocument()
      expect(save).toBeDisabled()
      expect(screen.queryByText(/unsaved changes/)).toBeNull()
      const savedLength = 'Ada Lovelace\nReact, TypeScript'.length
      await waitFor(() =>
        expect(screen.getByRole('list', { name: 'Your CVs' })).toHaveTextContent(`${savedLength.toLocaleString()} characters of text`),
      )
    })

    it('the box stops at 50,000 characters and shows the count', async () => {
      fetchDocuments.mockResolvedValue([cvDocument(1)])
      renderPage()
      const box = await screen.findByRole('textbox', { name: 'CV text' })
      expect(box).toHaveAttribute('maxLength', '50000')
      expect(box).toHaveAccessibleDescription(`${texts[1].length.toLocaleString()} / ${(50000).toLocaleString()} characters`)
    })

    it('a failed save keeps the edit and shows the reason next to the box', async () => {
      fetchDocuments.mockResolvedValue([cvDocument(1)])
      updateDocumentTextRequest.mockRejectedValue(new Error("Couldn't reach the server."))
      renderPage()
      const box = await screen.findByRole('textbox', { name: 'CV text' })
      fireEvent.change(box, { target: { value: 'edited' } })
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save text' })))

      expect(await screen.findByText("Couldn't reach the server.")).toBeInTheDocument()
      expect(box).toHaveValue('edited')
      expect(screen.getByText(/unsaved changes/)).toBeInTheDocument()
    })
  })

  describe('download and delete', () => {
    it('a CV with a file can be downloaded; the text-only sample cannot', async () => {
      fetchDocuments.mockResolvedValue([cvDocument(2), cvDocument(1, { fileName: null, hasFile: false, sizeBytes: null })])
      renderPage()
      const link = await screen.findByRole('link', { name: 'Download PDF (cv-2.pdf)' })
      expect(link.getAttribute('href')).toMatch(/\/api\/documents\/2\/file$/)
      expect(screen.queryByRole('link', { name: /Sample CV/ })).toBeNull()
    })

    it('Delete asks first, then removes the CV, confirms it and keeps focus on the list', async () => {
      fetchDocuments.mockResolvedValue([cvDocument(2), cvDocument(1)])
      deleteDocumentRequest.mockResolvedValue(null)
      renderPage()
      fireEvent.click(await screen.findByRole('button', { name: 'Delete cv-2.pdf' }))

      const dialog = screen.getByRole('dialog', { name: 'Delete CV' })
      expect(dialog).toHaveTextContent("Delete cv-2.pdf? Its file and its text are removed. It can't be undone.")
      await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' })))

      expect(deleteDocumentRequest).toHaveBeenCalledWith(2)
      expect(await screen.findByText('Deleted cv-2.pdf.')).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByRole('button', { name: 'cv-2.pdf' })).toBeNull())
      await waitFor(() => expect(document.activeElement).toHaveAttribute('id', 'my-cv-list-heading'))
      expect(await screen.findByRole('heading', { name: 'Text of cv-1.pdf' })).toBeInTheDocument()
    })

    it('deleting the last CV puts focus on the page title', async () => {
      fetchDocuments.mockResolvedValue([cvDocument(1)])
      deleteDocumentRequest.mockResolvedValue(null)
      renderPage()
      fireEvent.click(await screen.findByRole('button', { name: 'Delete cv-1.pdf' }))
      await act(async () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' })))

      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'My CV' })))
      expect(screen.queryByRole('list', { name: 'Your CVs' })).toBeNull()
    })

    it('Cancel keeps the CV; a failed delete shows the reason in the dialog', async () => {
      fetchDocuments.mockResolvedValue([cvDocument(1)])
      deleteDocumentRequest.mockRejectedValue(new Error("Couldn't reach the server."))
      renderPage()
      fireEvent.click(await screen.findByRole('button', { name: 'Delete cv-1.pdf' }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(deleteDocumentRequest).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: 'Delete cv-1.pdf' }))
      await act(async () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' })))
      expect(await within(screen.getByRole('dialog')).findByText("Couldn't reach the server.")).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'cv-1.pdf' })).toBeInTheDocument()
    })
  })
})
