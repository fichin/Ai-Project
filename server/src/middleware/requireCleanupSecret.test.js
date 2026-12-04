import { test } from 'node:test'
import assert from 'node:assert/strict'
import { secretMatches } from './requireCleanupSecret.js'

test('secretMatches accepts only the exact secret', () => {
  assert.equal(secretMatches('s3cret', 's3cret'), true)
  assert.equal(secretMatches('s3cre', 's3cret'), false)
  assert.equal(secretMatches('s3cretX', 's3cret'), false)
  assert.equal(secretMatches('S3CRET', 's3cret'), false)
})

test('with no secret configured, nothing matches, not even an empty header', () => {
  assert.equal(secretMatches('', ''), false)
  assert.equal(secretMatches(undefined, ''), false)
  assert.equal(secretMatches('anything', ''), false)
})

test('a missing header is a non-match, not a crash', () => {
  assert.equal(secretMatches(undefined, 's3cret'), false)
})
