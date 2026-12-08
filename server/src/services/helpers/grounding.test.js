// The shared anti-fabrication check, used by every helper.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groundingProblems } from './grounding.js'

const CV = `Ada Lovelace
Graduated 2024 from Leeds College.
Built a to-do app with React.
Built a kanban board used by 400 club members.`

const check = (item) => groundingProblems(item, 'Bullet 1', { maxText: 300, cvText: CV })

// A number elsewhere in the CV says nothing about this claim: the year she
// graduated is not a count of components.
test("a number must be in the text's own quotes, not just somewhere in the CV", () => {
  const problems = check({ text: 'Built 2024 React components.', evidence: ['Built a to-do app with React.'] })
  assert.deepEqual(problems, ["Bullet 1 has a number its quotes don't contain: 2024."])
})

// Whole numbers, not text: "40" is not inside "400".
test('a number is compared whole: 40 does not match a quote that says 400', () => {
  const problems = check({ text: 'Built a kanban board used by 40 club members.', evidence: ['Built a kanban board used by 400 club members.'] })
  assert.deepEqual(problems, ["Bullet 1 has a number its quotes don't contain: 40."])
})

test('a number from its own quote passes', () => {
  assert.deepEqual(check({ text: 'Built a kanban board for 400 members.', evidence: ['Built a kanban board used by 400 club members.'] }), [])
})
