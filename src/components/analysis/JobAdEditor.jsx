import { useId, useState } from 'react'
import Button from '../Button'
import { useSubmitState } from '../../hooks/useSubmitState'
import { MAX_JOB_AD_TEXT } from './analysisApi'

// The pasted job ad: the analysis compares the CV with this text.
function JobAdEditor({ application, onSave }) {
  const textId = useId()
  const initialText = application.jobPosting.rawText ?? ''
  const [text, setText] = useState(initialText)
  const [savedText, setSavedText] = useState(initialText)
  const { error, isSubmitting, submit } = useSubmitState()
  const hasChanges = text !== savedText

  async function handleSubmit(event) {
    event.preventDefault()
    await submit(async () => {
      const updated = await onSave(text)
      setSavedText(updated.rawText ?? '')
      setText(updated.rawText ?? '')
    })
  }

  return (
    <form className="details-card" onSubmit={handleSubmit} aria-labelledby={`${textId}-heading`}>
      <h2 id={`${textId}-heading`} className="details-card-title">
        Job ad
      </h2>
      <label htmlFor={textId} className="details-label">
        Paste the full job ad: what the role asks for is what your CV is compared with.
      </label>
      <textarea
        id={textId}
        className="details-textarea"
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={MAX_JOB_AD_TEXT}
        rows={12}
        aria-describedby={`${textId}-count`}
      />
      <div className="details-footer">
        <p id={`${textId}-count`} className="details-count">
          {text.length.toLocaleString()} / {MAX_JOB_AD_TEXT.toLocaleString()} characters
          {hasChanges && <span className="details-unsaved"> · unsaved changes</span>}
        </p>
        <Button type="submit" variant="primary" disabled={!hasChanges || isSubmitting}>
          {isSubmitting ? 'Saving...' : 'Save job ad'}
        </Button>
      </div>
      {error && (
        <p className="details-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

export default JobAdEditor
