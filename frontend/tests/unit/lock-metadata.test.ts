import test from 'node:test'
import assert from 'node:assert/strict'
import { extractRawLockValues, formatRawLockSummary } from '../../src/lib/lockMetadata.ts'

test('extractRawLockValues preserves zero and raw SAP strings without numeric coercion', () => {
  assert.deepEqual(extractRawLockValues([{ user_lock_raw: '0' }]), ['0'])
  assert.equal(formatRawLockSummary([{ user_lock_raw: '0' }]), '0')
  assert.deepEqual(extractRawLockValues([{ user_lock_raw: '64' }, { user_lock_raw: '128' }, { user_lock_raw: '64' }]), ['64', '128'])
  assert.equal(formatRawLockSummary([{ user_lock_raw: '00' }, { user_lock_raw: '64' }]), '00, 64')
})

test('extractRawLockValues treats empty, whitespace, null and undefined values as missing', () => {
  assert.deepEqual(extractRawLockValues([]), [])
  assert.deepEqual(extractRawLockValues([{ user_lock_raw: '' }, { user_lock_raw: '   ' }, { user_lock_raw: null }, {}]), [])
  assert.equal(formatRawLockSummary([{ user_lock_raw: '' }]), null)
  assert.equal(formatRawLockSummary(undefined), null)
})
