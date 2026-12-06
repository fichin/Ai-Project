import { useEffect, useId, useRef, useState } from 'react'
import Button from '../Button'
import Icon from '../icons/Icon'
import { isAbortError } from '../../lib/apiClient'
import { MAX_CV_BYTES, uploadCvRequest } from './cvApi'
import './CvDropzone.css'

// A fast, friendly answer before sending anything. Not a security check: the
// server reads the file's first bytes and decides for itself.
function checkFile(file) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (!isPdf) return 'Only PDF files can be uploaded.'
  if (file.size > MAX_CV_BYTES) return 'This file is too big. The limit is 5 MB.'
  if (file.size === 0) return 'This file is empty.'
  return null
}

// Two ways in: drop a file on the zone, or the real file input (styled, not
// hidden), which keyboards and screen readers reach like any other control.
function CvDropzone({ onUploaded, disabled = false, upload = uploadCvRequest }) {
  const inputId = useId()
  const [isDragging, setIsDragging] = useState(false)
  const [progress, setProgress] = useState(null) // null when not uploading
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState(null)
  const controllerRef = useRef(null)
  const isUploading = progress !== null

  // A file dropped next to the zone would otherwise be opened by the browser,
  // leaving the app. While this page is open, a dragged FILE is ignored
  // anywhere outside the zone; text and links still drag as usual.
  useEffect(() => {
    function ignoreFiles(event) {
      if (event.dataTransfer?.types?.includes('Files')) event.preventDefault()
    }
    window.addEventListener('dragover', ignoreFiles)
    window.addEventListener('drop', ignoreFiles)
    return () => {
      window.removeEventListener('dragover', ignoreFiles)
      window.removeEventListener('drop', ignoreFiles)
    }
  }, [])

  async function start(file) {
    if (!file || disabled || isUploading) return
    const problem = checkFile(file)
    if (problem) {
      setError(problem)
      return
    }
    setError(null)
    setFileName(file.name)
    setProgress(0)
    controllerRef.current = new AbortController()
    try {
      const document = await upload(file, { onProgress: setProgress, signal: controllerRef.current.signal })
      onUploaded?.(document)
    } catch (uploadError) {
      if (!isAbortError(uploadError)) setError(uploadError.message)
    } finally {
      setProgress(null)
      controllerRef.current = null
    }
  }

  function handleDragEnter(event) {
    event.preventDefault()
    if (!disabled) setIsDragging(true)
  }

  // A browser only allows a drop where dragover is cancelled too (and keeps
  // asking while the file moves); without this it opens the PDF itself.
  function handleDragOver(event) {
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
  }

  function handleDrop(event) {
    event.preventDefault()
    setIsDragging(false)
    start(event.dataTransfer.files?.[0])
  }

  return (
    <div
      className={`cv-dropzone ${isDragging ? 'cv-dropzone-active' : ''} ${disabled ? 'cv-dropzone-disabled' : ''}`}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsDragging(false)
      }}
      onDrop={handleDrop}
    >
      <div className="cv-dropzone-icon" aria-hidden="true">
        <Icon name="document" size={22} />
      </div>

      {isUploading ? (
        <div className="cv-dropzone-progress">
          <label htmlFor={`${inputId}-progress`}>Uploading {fileName}</label>
          <progress id={`${inputId}-progress`} max="100" value={progress}>
            {progress}%
          </progress>
          <Button variant="secondary" onClick={() => controllerRef.current?.abort()}>
            Cancel upload
          </Button>
        </div>
      ) : (
        <>
          <p className="cv-dropzone-title">Drop your CV here</p>
          <p className="cv-dropzone-hint">A PDF, up to 5 MB. We read the text out of it for you.</p>
          <input
            id={inputId}
            className="cv-dropzone-input"
            type="file"
            accept="application/pdf,.pdf"
            disabled={disabled}
            onChange={(event) => {
              start(event.target.files?.[0])
              // The same file can be chosen again after an error.
              event.target.value = ''
            }}
          />
          <label htmlFor={inputId} className="cv-dropzone-button">
            Choose a PDF
          </label>
        </>
      )}

      {error && (
        <p className="cv-dropzone-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export default CvDropzone
