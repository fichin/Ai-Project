// axe-core on every state of the My CV page a user can reach.
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MyCv from './MyCv'
import { ToastProvider } from '../components/toast/ToastProvider'
import { fetchDocument, fetchDocuments } from '../components/cv/cvApi'
import { useAuth } from '../context/useAuth'
import { axeViolations } from '../test/axe'

vi.mock('../context/useAuth')
vi.mock('../components/cv/cvApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchDocuments: vi.fn(),
  fetchDocument: vi.fn(),
}))

function cvDocument(id, fields = {}) {
  return {
    id,
    kind: 'cv',
    fileName: `cv-${id}.pdf`,
    sizeBytes: 120 * 1024,
    hasFile: true,
    textLength: 30,
    extractedText: 'Ada Lovelace\nFrontend developer',
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    ...fields,
  }
}

function renderPage({ documents, isDemo = false }) {
  useAuth.mockReturnValue({ user: { id: 1, name: 'Ada', isDemo } })
  fetchDocuments.mockResolvedValue(documents)
  fetchDocument.mockImplementation(async (id) => documents.find((d) => d.id === id))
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

// axe analyses every element: slow work, not a wait (see Pipeline.a11y.test.jsx).
describe('My CV accessibility (axe, WCAG A and AA)', { timeout: 15_000 }, () => {
  beforeEach(() => {
    fetchDocuments.mockReset()
    fetchDocument.mockReset()
  })

  it('the list with a CV open in the editor', async () => {
    renderPage({ documents: [cvDocument(2), cvDocument(1)] })
    await screen.findByRole('textbox', { name: 'CV text' })
    expect(await axeViolations()).toEqual([])
  })

  it('no CVs yet: only the dropzone', async () => {
    renderPage({ documents: [] })
    await screen.findByText('Drop your CV here')
    expect(await axeViolations()).toEqual([])
  })

  it('a dropzone error', async () => {
    renderPage({ documents: [] })
    fireEvent.change(await screen.findByLabelText('Choose a PDF'), {
      target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] },
    })
    // By its text: the toast alert region (always in the page) is an alert too.
    await screen.findByText('Only PDF files can be uploaded.')
    expect(await axeViolations()).toEqual([])
  })

  it('a demo visitor with the text-only sample CV', async () => {
    renderPage({ documents: [cvDocument(1, { fileName: null, hasFile: false, sizeBytes: null })], isDemo: true })
    await screen.findByRole('textbox', { name: 'CV text' })
    expect(await axeViolations()).toEqual([])
  })

  it('a scan with no text', async () => {
    renderPage({ documents: [cvDocument(3, { extractedText: '', textLength: 0 })] })
    await screen.findByText(/We found no text in this PDF/)
    expect(await axeViolations()).toEqual([])
  })

  it('the delete dialog', async () => {
    renderPage({ documents: [cvDocument(1)] })
    fireEvent.click(await screen.findByRole('button', { name: 'Delete cv-1.pdf' }))
    await screen.findByRole('dialog', { name: 'Delete CV' })
    expect(await axeViolations()).toEqual([])
  })
})
