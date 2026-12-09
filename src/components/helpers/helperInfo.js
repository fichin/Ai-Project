// What the page says about each helper, and how its output reads as plain
// text for the Copy button (the text alone: the quotes are for checking).
export const HELPER_INFO = {
  cv_tailor: {
    title: 'Tailored CV bullets',
    action: 'Tailor my CV bullets',
    pending: 'Writing CV bullets for this job. This can take up to 30 seconds.',
    empty: 'No CV bullets yet.',
    lastFailed: 'Your last CV bullets',
    copyLabel: 'Copy the bullets',
    copied: 'Copied the bullets.',
    items: (output) => output.bullets,
    asText: (output) => output.bullets.map((bullet) => `- ${bullet.text}`).join('\n'),
  },
  cover_letter: {
    title: 'Cover letter draft',
    action: 'Draft a cover letter',
    pending: 'Drafting a cover letter for this job. This can take up to 30 seconds.',
    empty: 'No cover letter yet.',
    lastFailed: 'Your last cover letter',
    copyLabel: 'Copy the letter',
    copied: 'Copied the letter.',
    items: (output) => output.paragraphs,
    asText: (output) => output.paragraphs.map((paragraph) => paragraph.text).join('\n\n'),
  },
  interview_coach: {
    title: 'Interview prep',
    action: 'Prepare for the interview',
    pending: 'Writing likely interview questions for this job. This can take up to 30 seconds.',
    empty: 'No interview prep yet.',
    lastFailed: 'Your last interview prep',
    copyLabel: 'Copy the prep',
    copied: 'Copied the interview prep.',
    // Questions have their own layout (InterviewQuestions), not a flat list.
    items: null,
    asText: (output) =>
      output.questions
        .map((question, index) =>
          [
            `${index + 1}. ${question.question}`,
            ...question.answerPoints.map((point) => `- ${point.text}`),
            question.gap.trim() && `To prepare: ${question.gap}`,
          ]
            .filter(Boolean)
            .join('\n'),
        )
        .join('\n\n'),
  },
}

export const HELPER_KINDS = Object.keys(HELPER_INFO)
