import { formatDate } from '../../lib/formatDate'
import { formatFileSize } from './formatFileSize'
import './CvList.css'

// Your CVs, newest first. Viewing and editing the text comes with each item.
function CvList({ documents }) {
  return (
    <ul className="cv-list" aria-label="Your CVs">
      {documents.map((document) => (
        <li key={document.id} className="cv-list-item">
          <p className="cv-list-name">{document.fileName ?? 'Sample CV (text only)'}</p>
          <p className="cv-list-meta">
            {[
              document.hasFile ? formatFileSize(document.sizeBytes) : null,
              `${document.textLength.toLocaleString()} characters of text`,
              `added ${formatDate(document.createdAt, { dateStyle: 'medium' })}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </li>
      ))}
    </ul>
  )
}

export default CvList
