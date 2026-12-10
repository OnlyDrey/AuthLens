import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assignmentProgress,
  classifyRoleReviewScope,
  formatReviewStatusCount,
  partitionRoleReviewProgress,
  ROLE_REVIEW_STATUS_LABELS,
} from '../../src/lib/reviewProgress.ts'

test('R5-08: classifyRoleReviewScope prioritizes canonical backend scope with deterministic ZC:/ZO: fallback', () => {
  assert.equal(classifyRoleReviewScope({ scope: 'business', role: 'CUSTOM' }), 'business')
  assert.equal(classifyRoleReviewScope({ scope: 'release', role: 'CUSTOM' }), 'release')
  assert.equal(classifyRoleReviewScope({ scope: 'other', role: 'ZC:FI:FOO' }), 'other')
  assert.equal(classifyRoleReviewScope({ role: 'ZC:FI:AP_CLERK:ENK' }), 'business')
  assert.equal(classifyRoleReviewScope({ role: 'ZO:MM:M:PR_REL_ST_E2_N1:ALL' }), 'release')
  assert.equal(classifyRoleReviewScope({ role: 'Z_SUPPORT_ROLE' }), 'other')
})

test('R5-08 & R5-09: assignmentProgress reconciles validated, removal, investigating, and pending to total', () => {
  const summary = assignmentProgress([
    { decision: 'Keep', review_coverage: { reviewed: true } },
    { decision: 'Keep', review_coverage: { reviewed: true } },
    { decision: 'Removal required', review_coverage: { reviewed: true } },
    { decision: 'Investigate', review_coverage: { reviewed: false } },
    { decision: 'Pending', review_coverage: { reviewed: false } },
    { decision: 'Outdated', review_coverage: { reviewed: false } },
  ])
  assert.equal(summary.total, 6)
  assert.equal(summary.reviewed, 3)
  assert.equal(summary.validated, 2)
  assert.equal(summary.kept, 2)
  assert.equal(summary.removal, 1)
  assert.equal(summary.investigating, 1)
  assert.equal(summary.pending, 2)
  assert.equal(summary.validated + summary.removal + summary.investigating + summary.pending, summary.total)
})

test('R5-08: partitionRoleReviewProgress cleanly separates business, release, and other roles including zero totals', () => {
  const parted = partitionRoleReviewProgress([
    { role: 'ZC:FI:AP:ENK', scope: 'business', decision: 'Keep', review_coverage: { reviewed: true } },
    { role: 'ZC:FI:PAY:ENS', scope: 'business', decision: 'Pending', review_coverage: { reviewed: false } },
    { role: 'ZO:MM:M:PR_REL_ST_E2_N1:ALL', scope: 'release', decision: 'Removal required', review_coverage: { reviewed: true } },
  ])
  assert.equal(parted.business.total, 2)
  assert.equal(parted.business.reviewed, 1)
  assert.equal(parted.business.validated, 1)
  assert.equal(parted.business.pending, 1)
  assert.equal(parted.release.total, 1)
  assert.equal(parted.release.reviewed, 1)
  assert.equal(parted.release.removal, 1)
  assert.equal(parted.other.total, 0)
  assert.equal(parted.other.pending, 0)
})

test('R5-09: formatReviewStatusCount formats count-first with hyphen and Validated label', () => {
  assert.equal(formatReviewStatusCount(3, ROLE_REVIEW_STATUS_LABELS.validated), '3 - Validated')
  assert.equal(formatReviewStatusCount(0, ROLE_REVIEW_STATUS_LABELS.removal), '0 - Removal recommended')
  assert.equal(formatReviewStatusCount(96, ROLE_REVIEW_STATUS_LABELS.pending), '96 - Pending')
  assert.equal(formatReviewStatusCount(2, ROLE_REVIEW_STATUS_LABELS.investigating), '2 - Under investigation')
})
