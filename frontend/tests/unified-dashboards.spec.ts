import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cleanup, createPeriod, decide, names, openReviews, openSod, seedGovernance, uniqueName } from './sod-fixture'
import { headers, postConfiguration } from './support'

// DSH-01 / REV-01 / DSH-02 / SOD-01 + Heatmap distinct Risks & Activities counters regression suite.
let directory: string
test.beforeEach(async ({ request }) => { directory = await seedGovernance(request, 'static') })
test.afterEach(async ({ request }) => { await cleanup(request, directory) })

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const noPageOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)

test('REV-01 Reviews Overview renders unified KPI row, mutually exclusive donut, separate coverage bars, visual/table toggle and collapsed decisions', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  // Record one role decision so Recorded/Derived/Uncovered and Review Decision Details carry real data.
  const assignments = (await (await request.get('/api/sod/queue', { headers, params: { context: 'current', kind: 'assignment', limit: 200 } })).json()).items as { key: string; user: string; ref: string; evidence_version: string }[]
  const first = assignments.find(item => item.user === names.a)!
  await decide(request, 'assignment', 'current', [{ key: first.key, user: first.user, ref: first.ref, evidence_version: first.evidence_version }], 'Keep')

  await page.goto('/#session=browser-test-session')
  await openReviews(page)
  const kpis = region(page, 'Review key figures')
  await expect(kpis).toBeVisible()
  for (const metric of ['users_in_scope', 'users_complete', 'users_requiring_review', 'outstanding_items']) {
    await expect(kpis.locator(`[data-metric="${metric}"]`)).toBeVisible()
  }

  // Mutually exclusive donut: Completed + Partly reviewed + Not started === Users in scope (3).
  const progress = region(page, 'Access Review Progress')
  await expect(progress.locator('.chart-donut')).toBeVisible()
  await expect(progress.getByRole('list', { name: 'Access Review Progress legend', exact: true }).locator('li')).toHaveCount(3)

  // Review Coverage: 3 separate segmented bars, never combined into one percentage.
  const coverage = region(page, 'Review Coverage')
  await expect(coverage.locator('.chart-segmented')).toHaveCount(3)
  await expect(coverage).toContainText('Role reviews')
  await expect(coverage).toContainText('Activity reviews')
  await expect(coverage).toContainText('Risk reviews')
  await expect(coverage).toContainText('Recorded')

  // Organizational review progress supports Table (default) and Visual toggle.
  const org = region(page, 'Organizational review progress')
  await expect(org.getByRole('table')).toBeVisible()
  await org.getByRole('button', { name: 'Visual', exact: true }).click()
  await expect(org.getByRole('list', { name: 'Organizational review completion', exact: true })).toBeVisible()
  await org.getByRole('button', { name: 'Table', exact: true }).click()
  await expect(org.getByRole('table')).toBeVisible()

  // Review Decision Details starts collapsed and opens with keyboard or click to 3 separated lists.
  const details = region(page, 'Review Decision Details')
  const toggle = details.getByRole('button', { name: 'Review Decision Details', exact: true })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.focus()
  await page.keyboard.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  for (const listName of ['Role reviews decisions', 'Activity reviews decisions', 'Risk reviews decisions']) {
    await expect(details.getByRole('list', { name: listName, exact: true })).toBeVisible()
  }

  // Review Periods is explicitly marked Global; Account reviews is explicitly marked Separate process.
  await expect(region(page, 'Review Periods')).toContainText('Global')
  await expect(region(page, 'Account reviews')).toContainText('Separate process')
})

test('SOD-01/SOD-02 SoD Overview places full-width heatmap at top with mode-specific summary columns, Totals row, Risk Exposure and CSV export', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const periodId = await createPeriod(request, uniqueName('SOD-01 Frozen'))
  await openSod(page)

  // SOD-01 consistent placement: full-width Conflict Heatmap sits at the top above Primary KPI row -> Risk Exposure.
  const kpis = region(page, 'SoD key figures')
  const heatmap = region(page, 'SAP user group heatmap')
  const exposure = region(page, 'Risk Exposure')
  await expect(kpis).toBeVisible()
  await expect(heatmap).toBeVisible()
  await expect(exposure).toBeVisible()
  const [kpiBox, heatBox, expBox] = await Promise.all([kpis.boundingBox(), heatmap.boundingBox(), exposure.boundingBox()])
  expect(kpiBox!.y).toBeGreaterThanOrEqual(heatBox!.y + heatBox!.height - 1)
  expect(expBox!.y).toBeGreaterThanOrEqual(kpiBox!.y + kpiBox!.height - 1)
  await expect(kpis.locator('[data-metric="enabled_risks"]')).toContainText('Global')

  // Verify mode-specific summary counters (Risks mode -> Users + Risks + Findings; Activities mode -> Users + Activities + Findings) and Totals row.
  const apiRisk = await (await request.get('/api/sod/matrix/risk?context=current&group_by=group&limit=200&summary=true', { headers })).json()
  for (const mode of ['Risks', 'Activities'] as const) {
    await heatmap.getByRole('button', { name: mode, exact: true }).click()
    const table = heatmap.getByRole('table')
    await expect(table.locator('thead th').nth(2)).toHaveText(mode)
    const headTexts = await table.locator('thead th').allInnerTexts()
    expect(headTexts.slice(0, 4)).toEqual(['SAP user group', 'Users', mode, 'Findings'])
    // Totals row preserves authoritative backend distinct counts (never summed across groups).
    const footCells = await table.locator('tfoot tr').first().locator('th, td').allInnerTexts()
    expect(footCells[0]).toBe('Totals')
    expect(footCells[1]).toBe(String(apiRisk.totals.users))
    expect(footCells[2]).toBe(String(mode === 'Risks' ? apiRisk.totals.risks : apiRisk.totals.activities))
    expect(footCells[3]).toBe(String(mode === 'Risks' ? apiRisk.totals.user_risk : apiRisk.totals.user_activity))
    for (const row of apiRisk.rows as { user: string; users: number; risks: number; activities: number; risk_findings: number; activity_findings: number }[]) {
      const cells = await table.locator('tbody tr').filter({ has: page.locator('th', { hasText: new RegExp(`^${row.user}$`) }) }).locator('th, td').allInnerTexts()
      expect(cells[1]).toBe(String(row.users))
      expect(cells[2]).toBe(String(mode === 'Risks' ? row.risks : row.activities))
      expect(cells[3]).toBe(String(mode === 'Risks' ? row.risk_findings : row.activity_findings))
    }
  }

  // Column visibility toggle hides Risks cleanly in header, body and footer in Risks mode.
  await heatmap.getByRole('button', { name: 'Risks', exact: true }).click()
  await heatmap.getByRole('button', { name: /^Columns for / }).click()
  const colDialog = page.getByRole('dialog', { name: /^Columns for / })
  await colDialog.getByLabel('Risks', { exact: true }).uncheck()
  await colDialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(heatmap.getByRole('table').locator('thead th:visible')).not.toContainText(['Risks'])
  await heatmap.getByRole('button', { name: /^Columns for / }).click()
  await page.getByRole('dialog', { name: /^Columns for / }).getByRole('button', { name: 'Reset columns', exact: true }).click()
  await page.getByRole('dialog', { name: /^Columns for / }).getByRole('button', { name: 'Done', exact: true }).click()

  // Export heatmap CSV includes mode-specific summary columns, Findings, and distinct totals.
  await heatmap.getByRole('button', { name: 'Risks', exact: true }).click()
  const download = page.waitForEvent('download')
  await heatmap.getByRole('button', { name: /Export heatmap CSV/ }).click()
  const csv = readFileSync((await (await download).path())!, 'utf8').replace(/^\ufeff/, '')
  const headerCols = csv.trim().split(/\r?\n/)[0].split(';').map(c => c.replace(/"/g, ''))
  expect(headerCols).toEqual(['SAP_USER_GROUP', 'RISK_ID', 'USERS_WITH_ITEM', 'USERS_IN_GROUP_WITH_ITEMS', 'RISKS_IN_GROUP', 'FINDINGS_IN_GROUP', 'DISTINCT_USERS_TOTAL', 'DISTINCT_RISKS_TOTAL', 'DISTINCT_FINDINGS_TOTAL'])

  // Frozen review context preserves distinct counters.
  await page.getByRole('combobox', { name: 'Review context', exact: true }).selectOption(periodId)
  const frozenFootRow = heatmap.getByRole('table').locator('tfoot tr').first()
  await expect(frozenFootRow).toContainText('Totals')
  const frozenFoot = await frozenFootRow.locator('th, td').allInnerTexts()
  expect(frozenFoot[1]).toBe(String(apiRisk.totals.users))
  expect(frozenFoot[2]).toBe(String(apiRisk.totals.risks))

  // Clicking Risks summary counter opens Risk Matrix filtered to that SAP user group.
  await page.getByRole('combobox', { name: 'Review context', exact: true }).selectOption('current')
  await heatmap.getByRole('row', { name: /^FIN\b/ }).getByRole('button', { name: /distinct detected risk/i }).click()
  await expect(page).toHaveURL(/#\/sod\/risk-matrix/)
  await expect(page.getByRole('complementary', { name: 'Filters', exact: true }).getByRole('button', { name: 'Remove SAP user group FIN', exact: true })).toBeVisible()

  // Risk Exposure chart drills down into Risk Matrix filtered to that risk.
  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  await region(page, 'Risk Exposure').getByRole('button', { name: /^Investigate risk R1\b/ }).click()
  await expect(page).toHaveURL(/#\/sod\/risk-matrix/)
  await expect(page.getByRole('complementary', { name: 'Filters', exact: true }).getByRole('button', { name: 'Remove Risk ID R1', exact: true })).toBeVisible()
})

test('DSH-02 Main Dashboard renders 4 KPIs with SoD on, 2 KPIs with SoD off, Account Review rename, and workspace links', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/#session=browser-test-session')
  const dashboard = region(page, 'Dashboard')
  const kpis = dashboard.getByRole('region', { name: 'Dashboard key figures', exact: true })
  await expect(kpis.locator('.ui-kpi')).toHaveCount(4)
  await expect(dashboard.getByRole('region', { name: 'Account Review', exact: true })).toBeVisible()
  await expect(dashboard.getByRole('region', { name: 'Review Progress', exact: true })).toHaveCount(0)
  // Segregation of Duties card links cleanly to SoD Overview and Reviews Overview.
  const sodCard = dashboard.getByRole('region', { name: 'Segregation of Duties', exact: true })
  await sodCard.getByRole('button', { name: 'Open Reviews Overview', exact: true }).click()
  await expect(page).toHaveURL(/#\/reviews/)
  await page.goto('/#session=browser-test-session')
  await dashboard.getByRole('region', { name: 'Segregation of Duties', exact: true }).getByRole('button', { name: 'Open SoD Overview', exact: true }).click()
  await expect(page).toHaveURL(/#\/sod/)

  // Turning SoD off hides SoD KPIs and SoD card while keeping Account Review and 2 primary KPIs.
  const cfg = (await (await request.get('/api/configuration', { headers })).json()).settings
  cfg.features.sod = false
  expect((await postConfiguration(request, cfg)).ok()).toBeTruthy()
  await page.goto('/#session=browser-test-session')
  await expect(kpis.locator('.ui-kpi')).toHaveCount(2)
  await expect(dashboard.getByRole('region', { name: 'Segregation of Duties', exact: true })).toHaveCount(0)
  await expect(dashboard.getByRole('region', { name: 'Account Review', exact: true })).toBeVisible()
})

for (const theme of ['light', 'dark'] as const) {
  for (const width of [375, 800, 1024, 1280, 1600]) {
    test(`all three unified dashboards fit without horizontal overflow (${theme} ${width}px)`, { tag: '@visual' }, async ({ page, request }) => {
      const cfg = (await (await request.get('/api/configuration', { headers })).json()).settings
      cfg.theme = theme
      expect((await postConfiguration(request, cfg)).ok()).toBeTruthy()
      await page.setViewportSize({ width, height: 950 })
      await page.goto('/#session=browser-test-session')
      await expect(region(page, 'Dashboard')).toBeVisible()
      expect(await noPageOverflow(page), `Main Dashboard ${theme} ${width}`).toBe(true)

      await page.goto('/#/sod')
      await expect(region(page, 'SoD key figures')).toBeVisible()
      expect(await noPageOverflow(page), `SoD Overview ${theme} ${width}`).toBe(true)

      await page.goto('/#/reviews')
      await expect(region(page, 'Review key figures')).toBeVisible()
      expect(await noPageOverflow(page), `Reviews Overview ${theme} ${width}`).toBe(true)
    })
  }
}
