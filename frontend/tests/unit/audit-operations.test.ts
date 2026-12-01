import test from 'node:test'
import assert from 'node:assert/strict'
import { describeAuditOperation } from '../../src/lib/auditOperations.ts'

test('known security audit operation IDs map to readable labels', () => {
  assert.equal(describeAuditOperation('session.login'), 'Signed in')
  assert.equal(describeAuditOperation('session.login_denied'), 'Sign-in denied')
  assert.equal(describeAuditOperation('user.delete'), 'Account deleted')
  assert.equal(describeAuditOperation('policy.session_inactivity_update'), 'Inactivity timeout updated')
  assert.equal(describeAuditOperation('backup.reauthenticated'), 'Backup key reauthentication succeeded')
})

test('unknown or empty security audit operation IDs fall back safely without throwing', () => {
  assert.equal(describeAuditOperation('custom.future_event'), 'Custom future event')
  assert.equal(describeAuditOperation('token-rotated'), 'Token rotated')
  assert.equal(describeAuditOperation(''), 'Unknown event')
})
