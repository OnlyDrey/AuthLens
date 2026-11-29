import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SUPPORTED_REPORT_CATALOG_VERSION,
  detectUiVersionMismatch,
  getUiVersionMismatch,
  observeServerUiAsset,
  resetUiVersionState,
  subscribeUiVersionMismatch,
  validateReportAvailability,
} from '../../src/lib/uiVersion.ts'

test('uiVersion ignores matching assets and non-production or dev values', () => {
  resetUiVersionState()
  assert.equal(detectUiVersionMismatch('/assets/index-abc123.js', '/assets/index-abc123.js'), null)
  assert.equal(detectUiVersionMismatch(null, '/assets/index-abc123.js'), null)
  assert.equal(detectUiVersionMismatch('/src/main.tsx', '/assets/index-abc123.js'), null)
  assert.equal(detectUiVersionMismatch('/assets/index-abc123.js', 'sha256:0123456789abcdef'), null)
  assert.equal(detectUiVersionMismatch('/assets/index-abc123.js', null), null)
})

test('uiVersion detects and notifies subscribers when server serves a newer entry script', () => {
  resetUiVersionState()
  let notifications = 0
  const unsub = subscribeUiVersionMismatch(() => { notifications += 1 })
  try {
    assert.equal(getUiVersionMismatch(), null)
    const detected = observeServerUiAsset('/assets/index-NEW999.js', '/assets/index-OLD111.js')
    assert.deepEqual(detected, { loaded: '/assets/index-OLD111.js', server: '/assets/index-NEW999.js' })
    assert.deepEqual(getUiVersionMismatch(), detected)
    assert.equal(notifications, 1)
    observeServerUiAsset('/assets/index-NEW999.js', '/assets/index-OLD111.js')
    assert.equal(notifications, 1)
  } finally {
    unsub()
    resetUiVersionState()
  }
})

test('validateReportAvailability accepts a valid v2 report catalog', () => {
  const res = validateReportAvailability({
    catalog_version: SUPPORTED_REPORT_CATALOG_VERSION,
    pages: ['review', 'access', 'sod', 'evidence', 'templates'],
    sod_enabled: true,
    reports: [
      {
        id: 'formal_access_review',
        page: 'review',
        title: 'Formal Access Review',
        description: 'Desc',
        formats: ['pdf', 'docx'],
        contexts: ['period'],
        available: true,
        reason: null,
        datasets: [],
        columns: null,
      },
    ],
  })
  assert.equal(res.valid, true)
  assert.equal(res.reason, null)
})

test('validateReportAvailability rejects mismatched catalog_version, unknown pages, and malformed entries', () => {
  const wrongVer = validateReportAvailability({ catalog_version: 99, pages: [], reports: [], sod_enabled: false })
  assert.equal(wrongVer.valid, false)
  assert.match(wrongVer.reason || '', /v99/)

  const badPage = validateReportAvailability({ catalog_version: 2, pages: ['future_tab'], reports: [], sod_enabled: false })
  assert.equal(badPage.valid, false)

  const badEntry = validateReportAvailability({ catalog_version: 2, pages: ['review'], reports: [{ id: 'broken' }], sod_enabled: true })
  assert.equal(badEntry.valid, false)
})
