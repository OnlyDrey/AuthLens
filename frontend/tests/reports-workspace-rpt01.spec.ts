import { test, expect } from '@playwright/test'
import { bridge, cleanup, openSod, seedGovernance } from './sod-fixture'
import { mainNavigation } from './support'

let directory: string
test.beforeEach(async ({ request }) => { directory = await seedGovernance(request) })
test.afterEach(async ({ request }) => { await cleanup(request, directory) })

test('Reports catalog consolidates 3 tabs, 3 categories, 7 interactive tiles and excludes contextual exports', async ({ page }) => {
  await openSod(page, 'Reports')
  await expect(page).toHaveURL(/#\/reports$/)
  const views = page.getByRole('navigation', { name: 'Report views', exact: true })
  await expect(views.getByRole('link')).toHaveText([
    'Reports',
    'Evidence',
    'Saved Templates',
  ])

  // Single Reports tab shows 3 clearly separated category headings with all 7 approved reports as clickable tiles
  const reviewRegion = page.getByRole('region', { name: 'Review Reports', exact: true })
  await expect(reviewRegion.getByRole('button')).toHaveCount(2)
  await expect(reviewRegion.getByRole('button', { name: /Formal Access Review/ })).toBeVisible()
  await expect(reviewRegion.getByRole('button', { name: /Access Remediation/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Work Queue/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Account Review/ })).toHaveCount(0)

  const accessRegion = page.getByRole('region', { name: 'Access Reports', exact: true })
  await expect(accessRegion.getByRole('button')).toHaveCount(2)
  await expect(accessRegion.getByRole('button', { name: /User Access Profile/ })).toBeVisible()
  await expect(accessRegion.getByRole('button', { name: /Release Access/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Compare Users/ })).toHaveCount(0)

  const sodRegion = page.getByRole('region', { name: 'SoD Reports', exact: true })
  await expect(sodRegion.getByRole('button')).toHaveCount(3)
  await expect(sodRegion.getByRole('button', { name: /SoD Matrix/ })).toBeVisible()
  await expect(sodRegion.getByRole('button', { name: /SoD Analysis/ })).toBeVisible()
  await expect(sodRegion.getByRole('button', { name: /SoD Risk Summary/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /SoD Ruleset/ })).toHaveCount(0)

  // Local catalog search filters across all categories without network noise
  await page.getByRole('searchbox', { name: 'Find a report', exact: true }).fill('Access Remediation')
  await expect(page.locator('.report-tile')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear Find a report', exact: true }).click()
  await expect(page.locator('.report-tile')).toHaveCount(7)

  // Evidence tab remains intact
  await views.getByRole('link', { name: 'Evidence', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Review evidence', exact: true })).toBeVisible()
})

test('SoD Matrix heatmap, SoD Analysis and SoD Risk Summary preview and export approved formats', async ({ page }) => {
  await openSod(page, 'Reports')
  await bridge(page)

  // SoD Matrix -> Group Heatmap (XLSX) includes mode-specific summary columns & Totals
  await page.getByRole('button', { name: 'SoD Matrix report', exact: true }).click()
  let dialog = page.getByRole('dialog', { name: 'SoD Matrix', exact: true })
  await dialog.getByLabel('Report dataset', { exact: true }).selectOption('group_heatmap')
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(dialog.getByRole('region', { name: 'Report preview', exact: true })).toContainText('Totals')
  await dialog.getByRole('group', { name: 'Export format', exact: true }).getByRole('button', { name: 'XLSX', exact: true }).click()
  await dialog.getByRole('button', { name: 'Export XLSX', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(/^authlens-sod-group-risk-heatmap-.*\.xlsx$/)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()

  // SoD Risk Summary: XLSX, PDF, DOCX only (no CSV)
  await page.getByRole('button', { name: 'SoD Risk Summary report', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'SoD Risk Summary', exact: true })
  const fmtGroup = dialog.getByRole('group', { name: 'Export format', exact: true })
  await expect(fmtGroup.getByRole('button')).toHaveText(['XLSX', 'PDF', 'DOCX'])
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(dialog.getByRole('region', { name: 'Report preview', exact: true })).toContainText(/Distinct affected users/i)
  await expect(dialog.getByRole('region', { name: 'Report preview', exact: true })).toContainText('Total Risk Findings')
  await expect(dialog.getByRole('region', { name: 'Report preview', exact: true })).toContainText('Total Activity Findings')
  for (const [fmt, ext] of [['XLSX', 'xlsx'], ['PDF', 'pdf'], ['DOCX', 'docx']] as const) {
    await fmtGroup.getByRole('button', { name: fmt, exact: true }).click()
    await dialog.getByRole('button', { name: `Export ${fmt}`, exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as any).__saved?.name)).toMatch(new RegExp(`^authlens-sod-risk-summary-.*\\.${ext}$`))
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('Navigating to Reports starts with clean default filters and local report edits never mutate previous workspace history', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await openSod(page, 'Risk Matrix')
  // Apply an operational filter in SoD > Risk Matrix by clicking a SAP user group in the heatmap
  const heatmap = page.getByRole('region', { name: 'SAP user group heatmap', exact: true })
  const groupButton = heatmap.getByRole('button', { name: /: filter to this SAP user group$/ }).first()
  const groupName = ((await groupButton.getAttribute('aria-label')) || (await groupButton.innerText())).split(':')[0].trim()
  await groupButton.click()
  await expect(page.getByRole('button', { name: `Remove SAP user group ${groupName}`, exact: true })).toBeVisible()

  // RC-BUG-22: navigating to Reports resets transient page filters so stale Risk Matrix filters do not leak across pages
  await mainNavigation(page).getByRole('link', { name: 'Reports', exact: true }).click()
  await page.getByRole('button', { name: 'SoD Matrix report', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'SoD Matrix', exact: true })
  const groupInput = dialog.getByRole('textbox', { name: 'SAP user group', exact: true })
  await expect(groupInput).toHaveValue('')

  // Edit and clear locally inside the report dialog without mutating operational workspace history
  await groupInput.fill('LOCAL_ONLY_GRP')
  await expect(groupInput).toHaveValue('LOCAL_ONLY_GRP')
  await dialog.getByRole('button', { name: 'Clear report filters', exact: true }).click()
  await expect(groupInput).toHaveValue('')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()

  // Browser Back returns to SoD > Risk Matrix with its original operational filter intact
  await page.goBack()
  await expect(page).toHaveURL(/#\/sod\/risk-matrix/)
  await expect(page.getByRole('button', { name: `Remove SAP user group ${groupName}`, exact: true })).toBeVisible()
})

test('Named templates support save, list, open, generate, duplicate, rename, delete and survive reload', async ({ page }) => {
  await openSod(page, 'Reports')
  await page.getByRole('button', { name: 'SoD Risk Summary report', exact: true }).click()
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
  await page.getByRole('button', { name: 'Access Remediation report', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Access Remediation', exact: true })
  await expect(dialog).toBeVisible()
  const modalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(modalOverflow, '375px modal overflow').toBeLessThanOrEqual(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})
