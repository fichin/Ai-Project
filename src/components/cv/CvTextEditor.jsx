import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Button from '../Button'
import { useSubmitState } from '../../hooks/useSubmitState'
import { MAX_CV_TEXT, fetchDocument } from './cvApi'
import { cvName } from './cvName'
import './CvTextEditor.css'

// The text we read out of one CV, to check and correct. The AI analysis
// (PR 12) works from this text, so a wrong word here is a wrong word there.
function CvTextEditor({ documentId, onSave }) {
  const { data: document, error, refetch } = useQuery({
    queryKey: ['documents', documentId],
    queryFn: ({ signal }) => fetchDocument(documentId, { signal }),
  })

  if (error) {
    return (
      <div className="cv-editor" role="alert">
        <p>{error.message}</p>
        <Button variant="secondary" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
    )
  }
  if (!document) return <p className="cv-editor-loading">Loading the text...</p>
  // A new key per document: switching CVs starts the box afresh.
  return <TextForm key={document.id} document={document} onSave={onSave} />
}

function TextForm({ document, onSave }) {
  const textId = useId()
  const initialText = document.extractedText ?? ''
  const [text, setText] = useState(initialText)
  const [savedText, setSavedText] = useState(initialText)
  const { error, isSubmitting, submit } = useSubmitState()
  const hasChanges = text !== savedText
  const hadNoText = initialText.trim() === ''

  async function handleSubmit(event) {
    event.preventDefault()
    await submit(async () => {
      const updated = await onSave(document, text)
      setSavedText(updated.extractedText ?? text)
    })
  }

  return (
    <form className="cv-editor" onSubmit={handleSubmit}>
      <h2 className="cv-editor-title">Text of {cvName(document)}</h2>
      {hadNoText && savedText.trim() === '' && (
        <p className="cv-editor-notice">
          We found no text in this PDF. It may be a scan (a picture of the page). Paste your CV text below instead.
        </p>
      )}
      <label htmlFor={textId} className="cv-editor-label">
        CV text
      </label>
      <textarea
        id={textId}
        className="cv-editor-textarea"
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={MAX_CV_TEXT}
        rows={16}
        aria-describedby={`${textId}-count`}
      />
      <div className="cv-editor-footer">
        <p id={`${textId}-count`} className="cv-editor-count">
          {text.length.toLocaleString()} / {MAX_CV_TEXT.toLocaleString()} characters
          {hasChanges && <span className="cv-editor-unsaved"> · unsaved changes</span>}
        </p>
        <Button type="submit" variant="primary" disabled={!hasChanges || isSubmitting}>
          {isSubmitting ? 'Saving...' : 'Save text'}
        </Button>
      </div>
      {error && (
        <p className="cv-editor-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

export default CvTextEditor
