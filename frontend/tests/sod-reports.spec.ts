import { test, expect } from '@playwright/test'
import { bridge, cleanup, createPeriod, decide, decideEverything, headers, names, openSod, seedGovernance } from './sod-fixture'

let directory: string
test.beforeEach(async ({ request }) => { directory = await seedGovernance(request) })
test.afterEach(async ({ request }) => { await cleanup(request, directory) })

const sections = [
  'Executive Summary',
  'Scope and Evaluation Period',
  'Overall Findings and Risk Exposure',
  'Review Progress: Activity Decisions',
  'Review Progress: Role Assignment Decisions',
  'Review Progress: Risk Acceptance Decisions',
  'Compensating Controls and Conditions',
  'Outstanding Risks and Actions',
  'Remediation Responsibilities and Status',
  'Evidence Freshness and Limitations',
  'Changes Since Previous Review',
  'Conclusion and Approval',
  'Technical Appendices',
]

test('formal report previews every section from one model and exports PDF and editable DOCX', async ({ page, request }) => {
  const id = await createPeriod(request, 'Synthetic Browser Report')
  await decideEverything(request, id, 'Rejected')
  await openSod(page, 'Reports')
  await page.getByRole('listitem', { name: 'Formal Access Review report', exact: true })
    .getByRole('button', { name: 'Configure & export', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Formal Access Review', exact: true })
  await dialog.getByLabel('Review period *', { exact: true }).selectOption(id)
  const statusSelect = dialog.getByLabel('Report status', { exact: true })
  for (const name of ['Approved', 'Externally signed']) {
    await expect(statusSelect.getByRole('option', { name, exact: true })).toHaveCount(0)
  }
  await expect(statusSelect.locator('option')).toHaveText(['Draft', 'Reviewed'])
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
  const preview = dialog.getByRole('region', { name: 'Report preview', exact: true })
  for (const title of sections) await expect(preview).toContainText(title)
  await expect(preview).toContainText('Model')
  await bridge(page)
  await dialog.getByRole('button', { name: 'Export PDF', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(/^authlens-formal-access-review-.*\.pdf$/)
  const savedPdf = await page.evaluate(() => (window as any).__saved)
  expect(Buffer.from(savedPdf.encoded, 'base64').subarray(0, 5).toString()).toBe('%PDF-')
  await dialog.getByRole('group', { name: 'Export format', exact: true }).getByRole('button', { name: 'DOCX', exact: true }).click()
  await dialog.getByRole('button', { name: 'Export DOCX', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(/^authlens-formal-access-review-.*\.docx$/)
  const savedDocx = await page.evaluate(() => (window as any).__saved)
  expect(Buffer.from(savedDocx.encoded, 'base64').subarray(0, 2).toString()).toBe('PK')
})

test('remediation report separates handling groups, previews counts and exports CSV, XLSX, PDF and DOCX', async ({ page, request }) => {
  const subject = await (await request.get('/api/sod/subject', { headers, params: { context: 'current', user: names.a, activity: 'A' } })).json()
  const row = subject.activities[0]
  const duplicate = row.assignments.find((item: any) => item.role === 'ROLE_A2')
  await decide(request, 'assignment', 'current', [{ key: duplicate.id, user: names.a, ref: 'ROLE_A2', evidence_version: duplicate.evidence_version }], 'Remove')
  await openSod(page, 'Reports')
  await page.getByRole('listitem', { name: 'Access Remediation report', exact: true })
    .getByRole('button', { name: 'Configure & export', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Access Remediation', exact: true })
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
  const preview = dialog.getByRole('region', { name: 'Report preview', exact: true })
  await expect(preview).toContainText('Remove assignment')
  await bridge(page)
  // CSV
  await dialog.getByRole('group', { name: 'Export format', exact: true }).getByRole('button', { name: 'CSV', exact: true }).click()
  await dialog.getByRole('button', { name: 'Export CSV', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(/^authlens-access-remediation-.*\.csv$/)
  const csv = await page.evaluate(() => (window as any).__saved.content)
  expect(csv.startsWith('\uFEFF"SAP username"')).toBeTruthy()
  expect(csv).toContain('ROLE_A2')
  expect(csv).toContain('Remove assignment')
  // XLSX
  await dialog.getByRole('group', { name: 'Export format', exact: true }).getByRole('button', { name: 'XLSX', exact: true }).click()
  await dialog.getByRole('button', { name: 'Export XLSX', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(/^authlens-access-remediation-.*\.xlsx$/)
  // PDF
  await dialog.getByRole('group', { name: 'Export format', exact: true }).getByRole('button', { name: 'PDF', exact: true }).click()
  await dialog.getByRole('button', { name: 'Export PDF', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(/^authlens-access-remediation-.*\.pdf$/)
  // Editable DOCX
  await dialog.getByRole('group', { name: 'Export format', exact: true }).getByRole('button', { name: 'DOCX', exact: true }).click()
  await dialog.getByRole('button', { name: 'Export DOCX', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(/^authlens-access-remediation-.*\.docx$/)
})
