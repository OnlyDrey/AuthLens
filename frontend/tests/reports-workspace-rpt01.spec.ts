import { test, expect } from '@playwright/test'
import { bridge, cleanup, openSod, seedGovernance } from './sod-fixture'
import { mainNavigation } from './support'

let directory: string
test.beforeEach(async ({ request }) => { directory = await seedGovernance(request) })
test.afterEach(async ({ request }) => { await cleanup(request, directory) })

test('Reports catalog enforces the approved 5 tabs, 7 reports, format pills and excludes contextual exports', async ({ page }) => {
  await openSod(page, 'Reports')
  await expect(page).toHaveURL(/#\/reports\/review$/)
  const views = page.getByRole('navigation', { name: 'Report views', exact: true })
  await expect(views.getByRole('link')).toHaveText([
    'Review Reports',
    'Access Reports',
    'SoD Reports',
    'Evidence',
    'Saved Templates',
  ])

  // Review Reports: Formal Access Review (PDF, DOCX) and Access Remediation (CSV, XLSX, PDF, DOCX)
  const list = page.getByRole('list', { name: 'Available reports', exact: true })
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await expect(list.getByRole('listitem', { name: 'Formal Access Review report', exact: true })).toContainText('PDF')
  await expect(list.getByRole('listitem', { name: 'Formal Access Review report', exact: true })).toContainText('DOCX')
  await expect(list.getByRole('listitem', { name: 'Access Remediation report', exact: true })).toContainText('XLSX')
  await expect(list.getByRole('listitem', { name: 'Work Queue report' })).toHaveCount(0)
  await expect(list.getByRole('listitem', { name: 'Account Review report' })).toHaveCount(0)

  // Local catalog search filters without network noise
  await page.getByRole('searchbox', { name: 'Find a report', exact: true }).fill('Remediation')
  await expect(list.getByRole('listitem')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear Find a report', exact: true }).click()
  await expect(list.getByRole('listitem')).toHaveCount(2)

  // Access Reports: User Access Profile and Release Access only
  await views.getByRole('link', { name: 'Access Reports', exact: true }).click()
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await expect(list.getByRole('listitem', { name: 'User Access Profile report', exact: true })).toContainText('DOCX')
  await expect(list.getByRole('listitem', { name: 'Release Access report', exact: true })).toContainText('XLSX')
  await expect(list.getByRole('listitem', { name: 'Compare Users report' })).toHaveCount(0)

  // SoD Reports: SoD Matrix, SoD Analysis, SoD Risk Summary only
  await views.getByRole('link', { name: 'SoD Reports', exact: true }).click()
  await expect(list.getByRole('listitem')).toHaveCount(3)
  const riskSummaryTile = list.getByRole('listitem', { name: 'SoD Risk Summary report', exact: true })
  await expect(riskSummaryTile).toContainText('XLSX')
  await expect(riskSummaryTile).toContainText('PDF')
  await expect(riskSummaryTile).toContainText('DOCX')
  await expect(list.getByRole('listitem', { name: 'SoD Ruleset report' })).toHaveCount(0)

  // Evidence tab remains intact
  await views.getByRole('link', { name: 'Evidence', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Review evidence', exact: true })).toBeVisible()
})

test('SoD Matrix heatmap, SoD Analysis and SoD Risk Summary preview and export approved formats', async ({ page }) => {
  await openSod(page, 'Reports')
  await page.getByRole('navigation', { name: 'Report views', exact: true })
    .getByRole('link', { name: 'SoD Reports', exact: true }).click()
  await bridge(page)

  // SoD Matrix -> Group Heatmap (XLSX) includes distinct Users, Risks, Activities & Distinct totals
  await page.getByRole('listitem', { name: 'SoD Matrix report', exact: true })
    .getByRole('button', { name: 'Configure & export', exact: true }).click()
  let dialog = page.getByRole('dialog', { name: 'SoD Matrix', exact: true })
  await dialog.getByLabel('Report dataset', { exact: true }).selectOption('group_heatmap')
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(dialog.getByRole('region', { name: 'Report preview', exact: true })).toContainText('Distinct totals')
  await dialog.getByRole('group', { name: 'Export format', exact: true }).getByRole('button', { name: 'XLSX', exact: true }).click()
  await dialog.getByRole('button', { name: 'Export XLSX', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(/^authlens-sod-group-risk-heatmap-.*\.xlsx$/)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()

  // SoD Risk Summary: XLSX, PDF, DOCX only (no CSV)
  await page.getByRole('listitem', { name: 'SoD Risk Summary report', exact: true })
    .getByRole('button', { name: 'Configure & export', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'SoD Risk Summary', exact: true })
  const fmtGroup = dialog.getByRole('group', { name: 'Export format', exact: true })
  await expect(fmtGroup.getByRole('button')).toHaveText(['XLSX', 'PDF', 'DOCX'])
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(dialog.getByRole('region', { name: 'Report preview', exact: true })).toContainText('distinct affected users')
  for (const [fmt, ext] of [['XLSX', 'xlsx'], ['PDF', 'pdf'], ['DOCX', 'docx']] as const) {
    await fmtGroup.getByRole('button', { name: fmt, exact: true }).click()
    await dialog.getByRole('button', { name: `Export ${fmt}`, exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(new RegExp(`^authlens-sod-risk-summary-.*\\.${ext}$`))
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('Report dialog inherits operational workspace filters without mutating them', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await openSod(page, 'Risk Matrix')
  // Apply an operational filter in SoD > Risk Matrix by clicking a SAP user group in the heatmap
  const heatmap = page.getByRole('region', { name: 'SAP user group heatmap', exact: true })
  const groupButton = heatmap.getByRole('button', { name: /: filter to this SAP user group$/ }).first()
  const groupName = ((await groupButton.getAttribute('aria-label')) || (await groupButton.innerText())).split(':')[0].trim()
  await groupButton.click()
  await expect(page.getByRole('button', { name: `Remove SAP user group ${groupName}`, exact: true })).toBeVisible()

  // Navigate to Reports > SoD Reports > SoD Matrix and confirm the operational filter is inherited
  await mainNavigation(page).getByRole('link', { name: 'Reports', exact: true }).click()
  await page.getByRole('navigation', { name: 'Report views', exact: true }).getByRole('link', { name: 'SoD Reports', exact: true }).click()
  await page.getByRole('listitem', { name: 'SoD Matrix report', exact: true })
    .getByRole('button', { name: 'Configure & export', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'SoD Matrix', exact: true })
  await expect(dialog).toContainText('Inherited from workspace')
  const groupInput = dialog.getByRole('textbox', { name: 'SAP user group', exact: true })
  await expect(groupInput).toHaveValue(groupName)

  // Edit locally, then restore inherited, then clear locally
  await groupInput.fill('LOCAL_ONLY_GRP')
  await dialog.getByRole('button', { name: 'Restore inherited filters', exact: true }).click()
  await expect(groupInput).toHaveValue(groupName)
  await dialog.getByRole('button', { name: 'Clear report filters', exact: true }).click()
  await expect(groupInput).toHaveValue('')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()

  // Go back to SoD > Risk Matrix — original operational filter must remain untouched
  await page.goBack()
  await page.goBack()
  await expect(page).toHaveURL(/#\/sod\/risk-matrix/)
  await expect(page.getByRole('button', { name: `Remove SAP user group ${groupName}`, exact: true })).toBeVisible()
})

test('Named templates support save, list, open, generate, duplicate, rename, delete and survive reload', async ({ page }) => {
  await openSod(page, 'Reports')
  await page.getByRole('navigation', { name: 'Report views', exact: true })
    .getByRole('link', { name: 'SoD Reports', exact: true }).click()
  await page.getByRole('listitem', { name: 'SoD Risk Summary report', exact: true })
    .getByRole('button', { name: 'Configure & export', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'SoD Risk Summary', exact: true })

  // Save a personal template
  await dialog.getByRole('group', { name: 'Export format', exact: true }).getByRole('button', { name: 'DOCX', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save as template', exact: true }).click()
  await dialog.getByLabel('Template name *', { exact: true }).fill('Quarterly Risk Pack')
  await dialog.getByLabel('Description', { exact: true }).fill('Board editable summary')
  await dialog.getByRole('button', { name: 'Save as new template', exact: true }).click()
  await expect(dialog.getByLabel('Template name *', { exact: true })).toHaveCount(0)

  // Save a shared template (local token has Admin rights)
  await dialog.getByRole('button', { name: 'Save as template', exact: true }).click()
  await dialog.getByLabel('Template name *', { exact: true }).fill('Shared Audit Summary')
  await dialog.getByLabel('Template scope', { exact: true }).selectOption('shared')
  await dialog.getByRole('button', { name: 'Save as new template', exact: true }).click()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()

  // Open Saved Templates tab and reload to confirm persistence
  await page.getByRole('navigation', { name: 'Report views', exact: true })
    .getByRole('link', { name: 'Saved Templates', exact: true }).click()
  await page.reload()
  const personalGroup = page.getByRole('region', { name: 'Personal templates', exact: true })
  const sharedGroup = page.getByRole('region', { name: 'Shared templates', exact: true })
  await expect(personalGroup).toContainText('Quarterly Risk Pack')
  await expect(sharedGroup).toContainText('Shared Audit Summary')

  // Generate directly from saved template
  await bridge(page)
  const card = personalGroup.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Quarterly Risk Pack', exact: true }) })
  await card.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(/^authlens-sod-risk-summary-.*\.docx$/)

  // Duplicate
  await card.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await expect(personalGroup).toContainText('Quarterly Risk Pack (Copy)')

  // Rename
  await card.getByRole('button', { name: 'Rename', exact: true }).click()
  const renameDialog = page.getByRole('dialog', { name: 'Rename report template', exact: true })
  await renameDialog.getByLabel('Template name', { exact: true }).fill('Monthly Risk Pack')
  await renameDialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(personalGroup).toContainText('Monthly Risk Pack')

  // Delete
  const renamedCard = personalGroup.getByRole('listitem').filter({ hasText: 'Monthly Risk Pack' })
  await renamedCard.getByRole('button', { name: 'Delete', exact: true }).click()
  const deleteDialog = page.getByRole('dialog', { name: 'Delete report template', exact: true })
  await deleteDialog.getByRole('button', { name: 'Delete template', exact: true }).click()
  await expect(personalGroup).not.toContainText('Monthly Risk Pack')
})

test('Reports workspace and configuration dialog keep zero horizontal overflow across viewports and themes', async ({ page }) => {
  await openSod(page, 'Reports')
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate(t => {
      document.documentElement.dataset.theme = t
      document.documentElement.classList.toggle('dark', t === 'dark')
    }, theme)
    for (const width of [375, 800, 1024, 1280, 1600]) {
      await page.setViewportSize({ width, height: 900 })
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `${theme} ${width}px catalog overflow`).toBeLessThanOrEqual(1)
    }
  }
  await page.setViewportSize({ width: 375, height: 900 })
  await page.getByRole('listitem', { name: 'Access Remediation report', exact: true })
    .getByRole('button', { name: 'Configure & export', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Access Remediation', exact: true })
  await expect(dialog).toBeVisible()
  const modalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(modalOverflow, '375px modal overflow').toBeLessThanOrEqual(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})
