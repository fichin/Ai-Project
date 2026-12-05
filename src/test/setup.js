// Runs once before the test file's module graph loads (see
// vite.config.js's `test.setupFiles`). Extends Vitest's `expect` with
// jest-dom matchers (toBeInTheDocument, toHaveClass, toBeDisabled, ...).
// React Testing Library's automatic post-test cleanup registers itself
// against the global `afterEach` that `test.globals: true` provides, so
// nothing else is needed here.
import '@testing-library/jest-dom'

// jsdom builds its whole CSS engine on the first getComputedStyle() call in a
// test file: about 150 ms alone, many times that when the full suite runs in
// parallel. Testing Library's getByRole (visibility check) and axe both call
// it, so without this the first such query in each file paid that one-time
// cost inside a single test's 5 s budget. That is what made
// Assistant.test.jsx's "Retry… auto-selects" test time out under load (and
// the next test fail on its leftovers). Paying it here, once per file before
// any test starts, keeps it out of every test's timer.
window.getComputedStyle(document.body)
