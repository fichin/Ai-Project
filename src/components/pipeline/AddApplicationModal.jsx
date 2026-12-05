import { useState } from 'react'
import Modal from '../Modal'
import Button from '../Button'
import { firstError, required } from '../../lib/validation'
import { useSubmitState } from '../../hooks/useSubmitState'
import { PIPELINE_STATUSES } from './pipelineStatuses'
import { SENIORITY_OPTIONS } from './pipelineFilters'
import './AddApplicationModal.css'

// Same rule as the server (PR 9): only web links, never javascript: or data:.
function isWebLink(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

function AddApplicationModal({ onClose, onSubmit }) {
  const [fields, setFields] = useState({ company: '', title: '', url: '', location: '', seniority: '', status: 'saved' })
  const { error, setError, isSubmitting, submit } = useSubmitState()

  const update = (name) => (event) => setFields((current) => ({ ...current, [name]: event.target.value }))

  async function handleSubmit(event) {
    event.preventDefault()
    const url = fields.url.trim()
    const validationError = firstError(
      required(fields.company, 'Company is required.'),
      required(fields.title, 'Job title is required.'),
      url && !isWebLink(url) ? 'The link must be a full web address, like https://example.com/jobs/1.' : null,
    )
    if (validationError) {
      setError(validationError)
      return
    }

    // Empty optional fields are left out, so the server stores nothing.
    await submit(() =>
      onSubmit({
        company: fields.company.trim(),
        title: fields.title.trim(),
        url: url || undefined,
        location: fields.location.trim() || undefined,
        seniority: fields.seniority || undefined,
        status: fields.status,
      }),
    )
  }

  return (
    <Modal title="Add application" onClose={onClose} closeOnOverlayClick={!isSubmitting}>
      <form className="application-form" onSubmit={handleSubmit} noValidate>
        {/* role="alert": read out as soon as it appears, from the server or the checks above. */}
        {error && (
          <p className="application-form-error" role="alert">
            {error}
          </p>
        )}

        <label className="application-form-field">
          Company
          <input type="text" value={fields.company} onChange={update('company')} autoFocus required maxLength={200} />
        </label>

        <label className="application-form-field">
          Job title
          <input type="text" value={fields.title} onChange={update('title')} required maxLength={200} />
        </label>

        <label className="application-form-field">
          {/* One inline span, so the hint stays on the label's line (the label is a column). */}
          <span>
            Link to the job ad <span className="application-form-optional">(optional)</span>
          </span>
          <input type="url" inputMode="url" value={fields.url} onChange={update('url')} placeholder="https://" maxLength={2000} />
        </label>

        <div className="application-form-row">
          <label className="application-form-field">
            <span>
              Location <span className="application-form-optional">(optional)</span>
            </span>
            <input type="text" value={fields.location} onChange={update('location')} maxLength={200} />
          </label>

          <label className="application-form-field">
            Level
            <select value={fields.seniority} onChange={update('seniority')}>
              <option value="">Not set</option>
              {SENIORITY_OPTIONS.filter((option) => option.id !== 'all').map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="application-form-field">
          Column
          <select value={fields.status} onChange={update('status')}>
            {PIPELINE_STATUSES.map((status) => (
              <option key={status.id} value={status.id}>
                {status.label}
              </option>
            ))}
          </select>
        </label>

        <div className="application-form-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={isSubmitting}>
            {isSubmitting ? 'Adding...' : 'Add application'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export default AddApplicationModal
