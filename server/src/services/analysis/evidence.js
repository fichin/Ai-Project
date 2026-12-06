// The check no schema can make: each "matched" skill quotes the CV, and the
// quote must really be in the CV. A made-up quote means a made-up match.

// Ignores what doesn't change the meaning: capital letters, runs of spaces
// and line breaks, and typographic quotes and dashes.
function normalize(text) {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
}

// "".includes("") is true for every text, so an empty (or tiny) quote would
// "prove" anything: it is never evidence.
const MIN_QUOTE_LENGTH = 3

export function evidenceAppears(cvText, quote) {
  const needle = normalize(quote)
  if (needle.length < MIN_QUOTE_LENGTH) return false
  return normalize(cvText).includes(needle)
}

// The matched skills whose quote is not in the CV ([] when all are).
export function findFabricatedEvidence(cvText, report) {
  return report.matched.filter((item) => !evidenceAppears(cvText, item.evidence)).map((item) => item.skill)
}
