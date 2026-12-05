import axe from 'axe-core'

// Runs axe-core (the engine behind most accessibility checkers) on a piece
// of rendered UI and returns readable WCAG A/AA violations, or [] if none.
//
// Two limits of running it in jsdom, so they are switched off on purpose:
// - color-contrast: nothing is drawn, so colours can't be measured
//   (checked by hand and in real-browser screenshots instead);
// - best-practice rules (like "all content inside landmarks"): a component
//   rendered alone in a test has no page layout around it.
export async function axeViolations(node = document.body) {
  const results = await axe.run(node, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: { 'color-contrast': { enabled: false } },
  })
  return results.violations.map(
    (violation) => `${violation.id}: ${violation.help} -> ${violation.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  )
}
