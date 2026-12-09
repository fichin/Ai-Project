// The interview coach's questions: each with the job ad line it comes from,
// the answer points with the CV lines they are based on, and what to prepare
// for. Plain text, never HTML, like every helper result.
function InterviewQuestions({ questions }) {
  return (
    <ol className="helper-result-items">
      {questions.map((question, index) => (
        <li key={index} className="helper-result-item">
          <h4 className="helper-result-question">{question.question}</h4>
          {question.jobAdQuotes.map((quote) => (
            <blockquote key={quote} className="helper-result-quote">
              <span className="sr-only">From the job ad: </span>“{quote}”
            </blockquote>
          ))}
          {question.answerPoints.length > 0 && (
            <ul className="helper-result-points">
              {question.answerPoints.map((point, pointIndex) => (
                <li key={pointIndex} className="helper-result-item">
                  <p className="helper-result-text">{point.text}</p>
                  {point.evidence.map((quote) => (
                    <blockquote key={quote} className="helper-result-quote">
                      <span className="sr-only">From your CV: </span>“{quote}”
                    </blockquote>
                  ))}
                </li>
              ))}
            </ul>
          )}
          {/* Any non-empty gap, also next to answer points (a partial match),
              the same rule as Copy. */}
          {question.gap.trim() !== '' && (
            <p className="helper-result-gap">
              <strong>To prepare:</strong> {question.gap}
            </p>
          )}
        </li>
      ))}
    </ol>
  )
}

export default InterviewQuestions
