import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Button from '../components/Button'
import Footer from '../components/Footer'
import ConfirmDialog from '../components/ConfirmDialog'
import CvDropzone from '../components/cv/CvDropzone'
import CvList from '../components/cv/CvList'
import CvTextEditor from '../components/cv/CvTextEditor'
import { cvName } from '../components/cv/cvName'
import {
  DOCUMENTS_QUERY_KEY,
  MAX_DOCUMENTS,
  deleteDocumentRequest,
  fetchDocuments,
  updateDocumentTextRequest,
} from '../components/cv/cvApi'
import { useDeleteConfirmation } from '../hooks/useDeleteConfirmation'
import { useAuth } from '../context/useAuth'
import { useToast } from '../components/toast/useToast'
import './MyCv.css'

function MyCv() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const { data: documents = [], isLoading, isFetching, error, refetch } = useQuery({
    queryKey: DOCUMENTS_QUERY_KEY,
    queryFn: ({ signal }) => fetchDocuments({ signal }),
  })
  const isShowingLoadingState = isLoading || (Boolean(error) && isFetching)
  const isFull = documents.length >= MAX_DOCUMENTS

  // The open CV: the one chosen, or else the newest.
  const [chosenId, setChosenId] = useState(null)
  const selectedId = documents.some((d) => d.id === chosenId) ? chosenId : (documents[0]?.id ?? null)

  // After a delete the item (and its focused button) is gone: focus goes to
  // the list heading, or to the page title when no CV is left.
  // A ref, not state: it only marks that the next list change needs focus.
  const focusAfterDeleteRef = useRef(false)
  useEffect(() => {
    if (!focusAfterDeleteRef.current) return
    focusAfterDeleteRef.current = false
    document.getElementById(documents.length > 0 ? 'my-cv-list-heading' : 'my-cv-title')?.focus()
  }, [documents.length])

  // Keeps the list's summary (length, date) in step with the saved text.
  const saveTextMutation = useMutation({
    mutationFn: ({ document, text }) => updateDocumentTextRequest(document.id, text),
    onSuccess: (updated) => {
      queryClient.setQueryData(['documents', updated.id], updated)
      queryClient.setQueryData(DOCUMENTS_QUERY_KEY, (list) =>
        (list ?? []).map((d) => (d.id === updated.id ? { ...d, textLength: updated.textLength, updatedAt: updated.updatedAt } : d)),
      )
      showToast({ tone: 'success', message: `Saved the text of ${cvName(updated)}.` })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (document) => deleteDocumentRequest(document.id),
    onSuccess: (_data, document) => {
      queryClient.setQueryData(DOCUMENTS_QUERY_KEY, (list) => (list ?? []).filter((d) => d.id !== document.id))
      queryClient.removeQueries({ queryKey: ['documents', document.id] })
      showToast({ tone: 'success', message: `Deleted ${cvName(document)}.` })
    },
  })
  const {
    pendingItem: deletingDocument,
    isDeleting,
    error: deleteError,
    request: handleRequestDelete,
    cancel: handleCancelDelete,
    confirm: handleConfirmDelete,
  } = useDeleteConfirmation(
    (document) => deleteMutation.mutateAsync(document),
    () => {
      focusAfterDeleteRef.current = true
    },
  )

  function handleUploaded(document) {
    // Newest first, like the list the server sends; the new CV opens below.
    queryClient.setQueryData(DOCUMENTS_QUERY_KEY, (list) => [document, ...(list ?? [])])
    // Reused as the open CV only when it carries the text; otherwise it loads.
    if (typeof document.extractedText === 'string') queryClient.setQueryData(['documents', document.id], document)
    setChosenId(document.id)
    showToast({
      tone: 'success',
      message:
        document.textLength > 0
          ? `Uploaded ${document.fileName}. We found ${document.textLength.toLocaleString()} characters of text.`
          : `Uploaded ${document.fileName}, but we found no text in it (maybe it's a scan).`,
    })
  }

  return (
    <div className="my-cv-page">
      <div className="my-cv-container">
        <div className="my-cv-header">
          <h1 className="page-title" id="my-cv-title" tabIndex={-1}>
            My CV
          </h1>
          <p className="page-subtitle">Upload your CV once, then compare it with any job you're going for.</p>
        </div>

        {isShowingLoadingState ? (
          <p className="my-cv-status-message">Loading your CVs...</p>
        ) : error ? (
          <div className="my-cv-status-message" role="alert">
            <p>{error.message}</p>
            <Button variant="secondary" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <>
            {user?.isDemo ? (
              // Only point at the sample when there is one: an older demo account,
              // or one that deleted it, has nothing below.
              <p className="my-cv-notice">
                {documents.length > 0
                  ? "Demo accounts can't upload files. The sample CV below shows how it works; create a free account to upload your own."
                  : "Demo accounts can't upload files. Create a free account to upload your own CV."}
              </p>
            ) : (
              <>
                {isFull && (
                  <p className="my-cv-notice">
                    You have {MAX_DOCUMENTS} CVs, the most you can keep. Delete one to upload another.
                  </p>
                )}
                <CvDropzone onUploaded={handleUploaded} disabled={isFull} />
              </>
            )}

            {documents.length > 0 && (
              <section className="my-cv-section" aria-labelledby="my-cv-list-heading">
                <h2 id="my-cv-list-heading" className="my-cv-section-title" tabIndex={-1}>
                  Your CVs <span className="my-cv-count">{documents.length} of {MAX_DOCUMENTS}</span>
                </h2>
                <CvList
                  documents={documents}
                  selectedId={selectedId}
                  onSelect={setChosenId}
                  onDelete={handleRequestDelete}
                />
              </section>
            )}

            {selectedId !== null && (
              <CvTextEditor
                documentId={selectedId}
                onSave={(document, text) => saveTextMutation.mutateAsync({ document, text })}
              />
            )}
          </>
        )}
      </div>
      <Footer />

      {deletingDocument && (
        <ConfirmDialog
          title="Delete CV"
          message={`Delete ${cvName(deletingDocument)}? Its file and its text are removed. It can't be undone.`}
          confirmLabel="Delete"
          isSubmitting={isDeleting}
          error={deleteError}
          onConfirm={handleConfirmDelete}
          onCancel={handleCancelDelete}
        />
      )}
    </div>
  )
}

export default MyCv
