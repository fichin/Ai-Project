import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MyCv from './MyCv'
import { ToastProvider } from '../components/toast/ToastProvider'
import { fetchDocuments, uploadCvRequest } from '../components/cv/cvApi'
import { useAuth } from '../context/useAuth'

vi.mock('../context/useAuth')
vi.mock('../components/cv/cvApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchDocuments: vi.fn(),
  uploadCvRequest: vi.fn(),
}))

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

  it('a failed load shows the error with Retry', async () => {
    fetchDocuments.mockRejectedValueOnce(new Error("Couldn't reach the server.")).mockResolvedValueOnce([])
    renderPage()
    expect(await screen.findByText("Couldn't reach the server.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Drop your CV here')).toBeInTheDocument()
  })
})
