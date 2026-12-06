import { useId } from 'react'
import { formatDate } from '../../lib/formatDate'
import { cvName } from '../cv/cvName'
import './FitReport.css'

// "mock" runs locally without a Groq key; "sample" is the demo's seeded report.
const MODEL_LABELS = { mock: 'offline mock model', sample: 'sample report made for the demo' }

function scoreLabel(score) {
  if (score >= 75) return 'Strong fit'
  if (score >= 50) return 'Partial fit'
  return 'Weak fit'
}

// One succeeded analysis: the score, matched skills with the CV quote that
// proves each, missing skills, and the reasons.
function FitReport({ analysis }) {
  const headingId = useId()
  const { report } = analysis
  const seconds = analysis.latencyMs == null ? null : (analysis.latencyMs / 1000).toFixed(1)
  const tokens = (analysis.inputTokens ?? 0) + (analysis.outputTokens ?? 0)
  const meta = [
    `Checked ${formatDate(analysis.createdAt)}`,
    `with ${cvName({ fileName: analysis.documentFileName })}`,
    MODEL_LABELS[analysis.model] ?? analysis.model,
    tokens > 0 && `${tokens.toLocaleString()} tokens`,
    seconds && `${Number(seconds).toLocaleString()} s`,
  ].filter(Boolean)

  return (
    <article className="fit-report" aria-labelledby={headingId}>
      <div className="fit-report-score">
        <h3 id={headingId} className="fit-report-heading">
          Fit score: {report.score} out of 100{' '}
          <span className="fit-report-verdict">({scoreLabel(report.score)})</span>
        </h3>
        <div className="fit-report-bar" aria-hidden="true">
          <div className="fit-report-bar-fill" style={{ width: `${report.score}%` }} />
        </div>
      </div>

      {analysis.isOutdated && (
        <p className="fit-report-outdated">
          This report is out of date: the CV text or the job ad changed since it was made. Check again for a fresh one.
        </p>
      )}

      <div className="fit-report-columns">
        <section>
          <h4 className="fit-report-subheading">You have ({report.matched.length})</h4>
          {report.matched.length === 0 ? (
            <p className="fit-report-empty">None of the skills the ad asks for were found in this CV.</p>
          ) : (
            <ul className="fit-report-list">
              {report.matched.map((item) => (
                <li key={item.skill} className="fit-report-matched">
                  <span className="fit-report-skill">{item.skill}</span>
                  <blockquote className="fit-report-quote">
                    <span className="sr-only">From your CV: </span>“{item.evidence}”
                  </blockquote>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h4 className="fit-report-subheading">Missing ({report.missing.length})</h4>
          {report.missing.length === 0 ? (
            <p className="fit-report-empty">Nothing the ad asks for is missing.</p>
          ) : (
            <ul className="fit-report-list">
              {report.missing.map((skill) => (
                <li key={skill} className="fit-report-missing">
                  {skill}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {report.reasons.length > 0 && (
        <section>
          <h4 className="fit-report-subheading">Why this score</h4>
          <ul className="fit-report-reasons">
            {report.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </section>
      )}

      <p className="fit-report-meta">{meta.join(' · ')}</p>
    </article>
  )
}

export default FitReport
