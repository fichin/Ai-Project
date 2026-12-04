// Checks on GitHub Actions files that no other test runs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const workflows = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows')

// Without --fail, curl exits 0 on a 401 or 500: the run stays green while
// the cleanup never happens (for example a secret mistyped on Render).
test('cleanup-demo.yml fails the run when the endpoint answers with an HTTP error', async () => {
  const yml = await readFile(path.join(workflows, 'cleanup-demo.yml'), 'utf8')
  const curl = /^\s*curl\s.*$/m.exec(yml)?.[0]
  assert.ok(curl, 'the workflow calls curl')

  const hasFail = /\s(--fail(-with-body)?|-[a-zA-Z]*f[a-zA-Z]*)(\s|$)/.test(curl)
  assert.ok(hasFail, `curl needs -f/--fail: ${curl.trim()}`)
})
