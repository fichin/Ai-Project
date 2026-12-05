import Icon from '../icons/Icon'
import { SENIORITY_OPTIONS } from './pipelineFilters'
import './PipelineToolbar.css'

// A native <select> is fine here (unlike for moving cards): if arrowing
// through it filters once per key, nothing is saved and nothing breaks.
function PipelineToolbar({ search, onSearchChange, seniority, onSeniorityChange, shown, total, isFiltered, searchRef }) {
  return (
    <div className="pipeline-toolbar">
      <div className="pipeline-search">
        <Icon name="search" size={16} />
        <input
          ref={searchRef}
          type="search"
          placeholder="Company or job title"
          aria-label="Search applications"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </div>
      <label className="pipeline-filter">
        <span>Level</span>
        <select value={seniority} onChange={(event) => onSeniorityChange(event.target.value)}>
          {SENIORITY_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {/* Always in the page, so a screen reader hears the new count when a
          filter changes (a status message, WCAG 4.1.3). */}
      <p className="pipeline-result-count" role="status">
        {isFiltered ? `Showing ${shown} of ${total} applications` : ''}
      </p>
    </div>
  )
}

export default PipelineToolbar
