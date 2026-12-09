import { useId } from 'react'
import Button from '../Button'
import { formatDate } from '../../lib/formatDate'
import { cvName } from '../cv/cvName'
import { useToast } from '../toast/useToast'
import { HELPER_INFO } from './helperInfo'
import InterviewQuestions from './InterviewQuestions'

// "mock" runs locally without a Groq key; "sample" is the demo's seeded run.
const MODEL_LABELS = { mock: 'offline mock model', sample: 'sample made for the demo' }

// One succeeded run: each bullet, paragraph or answer point next to the lines
// it is based on, so the reader can check it. Shown as plain text, never as HTML.
function HelperResult({ run }) {
  const headingId = useId()
  const { showToast } = useToast()
  const info = HELPER_INFO[run.helper]
  const seconds = run.latencyMs == null ? null : (run.latencyMs / 1000).toFixed(1)
  const tokens = (run.inputTokens ?? 0) + (run.outputTokens ?? 0)
  const meta = [
    `Written ${formatDate(run.createdAt)}`,
    `with ${cvName({ fileName: run.documentFileName })}`,
    MODEL_LABELS[run.model] ?? run.model,
    tokens > 0 && `${tokens.toLocaleString()} tokens`,
    seconds && `${Number(seconds).toLocaleString()} s`,
  ].filter(Boolean)

  async function copy() {
    try {
      await navigator.clipboard.writeText(info.asText(run.output))
      showToast({ tone: 'success', message: info.copied })
    } catch {
      showToast({ tone: 'error', message: "Couldn't copy. Select the text and copy it yourself." })
    }
  }

  return (
    <article className="helper-result" aria-labelledby={headingId}>
      <div className="helper-result-header">
        <h3 id={headingId} className="helper-result-heading">
          {info.title}
        </h3>
        <Button variant="secondary" onClick={copy}>
          {info.copyLabel}
        </Button>
      </div>

      {run.isOutdated && (
        <p className="helper-result-outdated">
          This draft is out of date: the CV text or the job ad changed since it was written. Run it again for a fresh one.
        </p>
      )}

      {info.items === null ? (
        <InterviewQuestions questions={run.output.questions} />
      ) : (
        <ol className="helper-result-items">
          {info.items(run.output).map((item, index) => (
            <li key={index} className="helper-result-item">
              {item.skill && <span className="helper-result-skill">For: {item.skill}</span>}
              <p className="helper-result-text">{item.text}</p>
              {item.evidence.map((quote) => (
                <blockquote key={quote} className="helper-result-quote">
                  <span className="sr-only">From your CV: </span>“{quote}”
                </blockquote>
              ))}
            </li>
          ))}
        </ol>
      )}

      <p className="helper-result-meta">{meta.join(' · ')}</p>
    </article>
  )
}

export default HelperResult
