import { useQuery, useQueryClient } from '@tanstack/react-query'
import Button from '../components/Button'
import Footer from '../components/Footer'
import CvDropzone from '../components/cv/CvDropzone'
import CvList from '../components/cv/CvList'
import { DOCUMENTS_QUERY_KEY, MAX_DOCUMENTS, fetchDocuments } from '../components/cv/cvApi'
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

  function handleUploaded(document) {
    // Newest first, like the list the server sends.
    queryClient.setQueryData(DOCUMENTS_QUERY_KEY, (list) => [document, ...(list ?? [])])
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
          <h1 className="page-title">My CV</h1>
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
              <p className="my-cv-notice">
                Demo accounts can&apos;t upload files. The sample CV below shows how it works; create a free account to
                upload your own.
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
                <h2 id="my-cv-list-heading" className="my-cv-section-title">
                  Your CVs <span className="my-cv-count">{documents.length} of {MAX_DOCUMENTS}</span>
                </h2>
                <CvList documents={documents} />
              </section>
            )}
          </>
        )}
      </div>
      <Footer />
    </div>
  )
}

export default MyCv
