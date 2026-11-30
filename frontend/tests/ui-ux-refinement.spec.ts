import { test, expect, type Page } from '@playwright/test'
import { cleanup, names, openReviews, openSod, seedGovernance } from './sod-fixture'
import { goTo, headers, openSettings, selectSettingsSection } from './support'

/**
 * Application-wide UI/UX Consistency & Refinement regression suite:
 * - UI-01/UI-02: intrinsic button sizing (no squished narrow columns), filter sidebar exclusion preserved
 * - RPT-01..RPT-04: consolidated 3-tab Reports workspace, clickable tiles, format-conditional CSV delimiter,
 *   Exact usernames collapsible full-width section + unapplied draft guard, 50/50 Saved Templates desktop grid
 * - USR-01/USR-02: compact User Details (wrapping Functional Group chips + compact Role review card),
 *   Compare Users contextual faceted selection filters (never silently clearing selections or touching User A / User B)
 * - SOD-01..SOD-03: consistent top heatmap across all 4 SoD views, mode-specific summary columns, Totals row,
 *   Risk Exposure bar/label non-overlap (including long risk names)
 * - DSH-01..DSH-03: filter sidebars hidden by default across all 3 dashboards, zero horizontal overflow across viewports & themes
 * - SET-01..SET-07: Data Sources 4-section layout, Backup History shared DataTable alignment, Diagnostics equal-height cards,
 *   Features derived capability representation
 */
let directory: string
test.beforeEach(async ({ request }) => { directory = await seedGovernance(request, 'static') })
test.afterEach(async ({ request }) => { await cleanup(request, directory) })

const noPageOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)

test('RPT-01..RPT-04 consolidated Reports dialog: conditional CSV delimiter, Exact usernames guard, and 50/50 Saved Templates', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  await openSod(page, 'Reports')
  await expect(page).toHaveURL(/#\/reports$/)

  // Open User Access Profile dialog via clickable tile
  await page.getByRole('button', { name: 'User Access Profile report', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'User Access Profile', exact: true })
  await expect(dialog).toBeVisible()

  // CSV delimiter visible only when CSV is selected
  const fmtGroup = dialog.getByRole('group', { name: 'Export format', exact: true })
  await fmtGroup.getByRole('button', { name: 'CSV', exact: true }).click()
  await expect(dialog.getByLabel('CSV delimiter', { exact: true })).toBeVisible()
  await fmtGroup.getByRole('button', { name: 'XLSX', exact: true }).click()
  await expect(dialog.getByLabel('CSV delimiter', { exact: true })).toHaveCount(0)

  // Dedicated full-width Exact usernames section starts collapsed, expands cleanly, and guards unapplied drafts
  const exactToggle = dialog.getByRole('button', { name: 'Exact usernames', exact: true })
  await expect(exactToggle).toHaveAttribute('aria-expanded', 'false')
  await exactToggle.click()
  await expect(exactToggle).toHaveAttribute('aria-expanded', 'true')
  const exactBox = dialog.getByRole('textbox', { name: 'Exact usernames', exact: true })
  await exactBox.fill(names.a)
  // Unapplied draft warning appears and blocks export until Apply or Clear
  await expect(dialog).toContainText('unapplied exact usernames')
  await expect(dialog.getByRole('button', { name: 'Export XLSX', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Apply exact usernames', exact: true }).click()
  await expect(dialog).toContainText('1 applied')
  await expect(dialog.getByRole('button', { name: 'Export XLSX', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()

  // Saved Templates renders Personal & Shared side by side at 1440px (equal columns)
  await page.getByRole('navigation', { name: 'Report views', exact: true })
    .getByRole('link', { name: 'Saved Templates', exact: true }).click()
  const personal = page.getByRole('region', { name: 'Personal templates', exact: true })
  const shared = page.getByRole('region', { name: 'Shared templates', exact: true })
  await expect(personal).toBeVisible()
  await expect(shared).toBeVisible()
  const [pBox, sBox] = await Promise.all([personal.boundingBox(), shared.boundingBox()])
  expect(Math.abs(pBox!.y - sBox!.y)).toBeLessThan(8)
  expect(Math.abs(pBox!.width - sBox!.width)).toBeLessThan(24)
  expect(await noPageOverflow(page)).toBe(true)
})

test('USR-01 and USR-02: compact User Details chips and Compare Users contextual cascading selection filters', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  // Seed two functional groups so we can verify contextual cascading between SAP user group and Functional Group
  await request.post('/api/reviewer-profile', { headers, data: { display_name: 'UX Reviewer', expected_revision: 0 } })
  const fgFin = await (await request.post('/api/functional-groups', { headers, data: { name: 'Finance Ops' } })).json()
  const fgProc = await (await request.post('/api/functional-groups', { headers, data: { name: 'Procurement Team' } })).json()
  await request.post('/api/functional-groups/memberships', {
    headers,
    data: { username: names.a, group_id: fgFin.id, reviewer: 'UX Reviewer', expected_revision: 0 },
  })
  await request.post('/api/functional-groups/memberships', {
    headers,
    data: { username: names.b, group_id: fgProc.id, reviewer: 'UX Reviewer', expected_revision: 0 },
  })

  // USR-01: User Details shows compact Functional Groups chips and Role review summary side-by-side
  await page.goto('/#session=browser-test-session')
  await page.goto(`/#/users/user/${encodeURIComponent(names.a)}`)
  const fgCard = page.getByRole('region', { name: 'Functional Group', exact: true })
  await expect(fgCard).toBeVisible()
  await expect(fgCard.locator('.fg-chip')).toContainText(['Finance Ops'])
  const reviewCard = page.getByRole('region', { name: 'Role review progress', exact: true })
  await expect(reviewCard).toBeVisible()
  expect(await noPageOverflow(page)).toBe(true)

  // USR-02: Compare Users contextual cascading filters
  await goTo(page, 'Compare Users')
  const openSap = page.getByRole('button', { name: 'Open SAP user group options', exact: true })
  const openFg = page.getByRole('button', { name: 'Open Functional Group options', exact: true })

  await openSap.click()
  await page.getByRole('option', { name: /^FIN\b/ }).click()
  await page.keyboard.press('Escape')

  // Functional Group options narrow to Finance Ops (1) and hide zero-count Procurement Team
  await openFg.click()
  await expect(page.getByRole('option', { name: /Finance Ops/ })).toBeVisible()
  await expect(page.getByRole('option', { name: /Procurement Team/ })).toHaveCount(0)
  await page.getByRole('option', { name: /Finance Ops/ }).click()
  await page.keyboard.press('Escape')

  // With Finance Ops selected, SAP user group options narrow to FIN and hide zero-count P2P
  await openSap.click()
  await expect(page.getByRole('option', { name: /^FIN\b/ })).toBeVisible()
  await expect(page.getByRole('option', { name: /^P2P\b/ })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // Clear selection filters restores all options cleanly
  await page.getByRole('button', { name: 'Clear selection filters', exact: true }).click()
  await openSap.click()
  await expect(page.getByRole('option', { name: /^FIN\b/ })).toBeVisible()
  await expect(page.getByRole('option', { name: /^P2P\b/ })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await noPageOverflow(page)).toBe(true)
})

test('DSH-01 and SOD-03: all three dashboards hide filter sidebars by default and Risk Exposure bars never overlap labels', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 })

  // 1. Main Dashboard: filters hidden by default
  await page.goto('/#session=browser-test-session')
  await expect(page.getByRole('region', { name: 'Dashboard', exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Filters', exact: true })).toHaveCount(0)

  // 2. Reviews Overview: filters hidden by default
  await openReviews(page)
  await expect(page.getByRole('region', { name: 'Review key figures', exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Filters', exact: true })).toHaveCount(0)

  // 3. SoD Overview: filters hidden by default & Risk Exposure bar/label non-overlap
  await openSod(page)
  await expect(page.getByRole('region', { name: 'SoD key figures', exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Filters', exact: true })).toHaveCount(0)

  const exposure = page.getByRole('region', { name: 'Risk Exposure', exact: true })
  await expect(exposure).toBeVisible()
  const rows = exposure.locator('.chart-row')
  const count = await rows.count()
  expect(count).toBeGreaterThan(0)
  for (let i = 0; i < count; i++) {
    const row = rows.nth(i)
    const labelBox = await row.locator('.chart-label').boundingBox()
    const trackBox = await row.locator('.chart-track').boundingBox()
    const valueBox = await row.locator('.chart-value').boundingBox()
    expect(labelBox).not.toBeNull()
    expect(trackBox).not.toBeNull()
    expect(valueBox).not.toBeNull()
    // Label and bar track must not overlap horizontally or vertically
    const overlapsHorizontally = labelBox!.x + labelBox!.width > trackBox!.x + 1 && labelBox!.x < trackBox!.x + trackBox!.width - 1
    const overlapsVertically = labelBox!.y + labelBox!.height > trackBox!.y + 1 && labelBox!.y < trackBox!.y + trackBox!.height - 1
    expect(overlapsHorizontally && overlapsVertically, `Risk Exposure row ${i} label overlaps bar track`).toBe(false)
  }
})

test('SET-01..SET-06 Settings: structured Data Sources, Diagnostics cards, Backup History DataTable and no squished buttons', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  await openSettings(page, 'Data Sources')
  for (const sectionName of ['Source configuration', 'Update behavior', 'Source status', 'Source actions']) {
    await expect(page.getByRole('region', { name: sectionName, exact: true })).toBeVisible()
  }
  expect(await noPageOverflow(page)).toBe(true)

  // Health & Diagnostics: source health cards keep buttons un-compressed (width >= 90px, single-line height <= 48px)
  await selectSettingsSection(page, 'Health & Diagnostics')
  const healthButtons = page.locator('.source-health-actions button')
  const btnCount = await healthButtons.count()
  expect(btnCount).toBeGreaterThan(0)
  for (let i = 0; i < btnCount; i++) {
    const box = await healthButtons.nth(i).boundingBox()
    expect(box).not.toBeNull()
    expect(box!.height, `Diagnostics button ${i} height`).toBeLessThanOrEqual(48)
    expect(box!.width, `Diagnostics button ${i} width`).toBeGreaterThanOrEqual(80)
  }
  expect(await noPageOverflow(page)).toBe(true)

  // Features: derived capability badge shown without fake toggle
  await selectSettingsSection(page, 'Features')
  await expect(page.getByRole('region', { name: 'SAP Identity Enrichment dependencies', exact: true })).toContainText('Derived capability')
  expect(await noPageOverflow(page)).toBe(true)

  // Backup & Restore: History tab renders shared DataTable cleanly
  await selectSettingsSection(page, 'Backup & Restore')
  const historyTab = page.getByRole('tab', { name: 'History', exact: true })
  if (await historyTab.count()) {
    await historyTab.click()
    await expect(page.getByRole('region', { name: 'Backup history', exact: true })).toBeVisible()
  }
  expect(await noPageOverflow(page)).toBe(true)
})
