import { formatDate } from '../../lib/formatDate'
import Icon from '../icons/Icon'
import { documentFileUrl } from './cvApi'
import { formatFileSize } from './formatFileSize'
import { cvName } from './cvName'
import './CvList.css'

// Your CVs, newest first. The name opens that CV's text below the list.
function CvList({ documents, selectedId, onSelect, onDelete }) {
  return (
    <ul className="cv-list" aria-label="Your CVs">
      {documents.map((document) => {
        const isSelected = document.id === selectedId
        return (
          <li key={document.id} className={`cv-list-item ${isSelected ? 'cv-list-item-selected' : ''}`}>
            <div className="cv-list-text">
              <button
                type="button"
                className="cv-list-name"
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => onSelect(document.id)}
              >
                {cvName(document)}
              </button>
              <p className="cv-list-meta">
                {[
                  document.hasFile ? formatFileSize(document.sizeBytes) : null,
                  `${document.textLength.toLocaleString()} characters of text`,
                  `added ${formatDate(document.createdAt, { dateStyle: 'medium' })}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="cv-list-actions">
              {document.hasFile && (
                <a className="cv-list-download" href={documentFileUrl(document.id)} download>
                  {/* The space sits outside the span, or the name reads "PDF(cv.pdf)". */}
                  Download PDF{' '}
                  <span className="sr-only">({cvName(document)})</span>
                </a>
              )}
              <button
                type="button"
                className="cv-list-delete"
                aria-label={`Delete ${cvName(document)}`}
                title="Delete"
                onClick={() => onDelete(document)}
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export default CvList
