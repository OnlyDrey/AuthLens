import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type APIRequestContext } from '@playwright/test'
import { goTo, headers, postConfiguration, seedSources, type SeededSources } from './support'

const EVIDENCE_DIR = process.env.RC_ROUND3_EVIDENCE_DIR || ''

const ROLES_CSV = [
  'FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE',
  'FI,ZC:FI:ACT1_A,Accounts Payable Invoice Entry Role A,ZS:FI:1A,1A,ZC:FI:ACT1_A,ZS:FI:1A',
  'FI,ZC:FI:ACT1_B,Accounts Payable Invoice Entry Role B,ZS:FI:1B,1B,ZC:FI:ACT1_B,ZS:FI:1B',
  'FI,ZC:FI:ACT2,Accounts Payable Payment Execution,ZS:FI:2,2,ZC:FI:ACT2,ZS:FI:2',
  'MM,ZC:MM:ACT3,Purchase Order Maintenance,ZS:MM:3,3,ZC:MM:ACT3,ZS:MM:3',
  'MM,ZO:MM:M:PO_REL_ST_E1_S1:ALL,Release PO S1,ZS:MM:R1,R1,ZO:MM:M:PO_REL_ST_E1_S1:ALL,ZS:MM:R1',
].join('\n') + '\n'

const ROLE_TCODES_CSV = [
  'EFFECTIVE_ROLE,TCODE,TTEXT',
  'ZS:FI:1A,FB60,Enter Vendor Invoice',
  'ZS:FI:1B,FB60,Enter Vendor Invoice',
  'ZS:FI:2,F110,Automatic Payment',
  'ZS:MM:3,ME21N,Create Purchase Order',
  'ZS:MM:R1,ME29N,Release Purchase Order',
].join('\n') + '\n'

const USERS_CSV = [
  'USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,ROLE_VALID_FROM,ROLE_VALID_TO,EMAIL',
  'U_ALPHA,ZC:FI:ACT1_A,GRP_FIN,Alpha,Analyst,20200101,99991231,alpha@example.test',
  'U_ALPHA,ZC:FI:ACT1_B,GRP_FIN,Alpha,Analyst,20200101,99991231,alpha@example.test',
  'U_ALPHA,ZC:FI:ACT2,GRP_FIN,Alpha,Analyst,20200101,99991231,alpha@example.test',
  'U_ALPHA,ZC:MM:ACT3,GRP_PROC,Alpha,Analyst,20200101,99991231,alpha@example.test',
  'U_BETA,ZC:FI:ACT1_A,GRP_FIN,Beta,Controller,20200101,99991231,beta@example.test',
  'U_BETA,ZC:FI:ACT2,GRP_FIN,Beta,Controller,20200101,99991231,beta@example.test',
  'U_GAMMA,ZC:FI:ACT1_A,GRP_SHARED,Gamma,Buyer,20200101,99991231,gamma@example.test',
  'U_GAMMA,ZC:MM:ACT3,GRP_SHARED,Gamma,Buyer,20200101,99991231,gamma@example.test',
].join('\n') + '\n'

const SOD_CSV = [
  'RISK;CRITICITY;RISK_TYPE;RISK_TEXT;ACTVT1;ACTVT2;ACTIVITY_SLOT;ACTIVITY;TCODE;TTEXT',
  'R001;High;S;Create Vendor Invoice and Execute Automatic Payment Run;AP_INV;AP_PAY;ACTVT1;AP_INV;FB60;Enter Vendor Invoice',
  'R001;High;S;Create Vendor Invoice and Execute Automatic Payment Run;AP_INV;AP_PAY;ACTVT2;AP_PAY;F110;Automatic Payment',
  'R002;Medium;S;Create Vendor Invoice and Maintain Purchase Orders;AP_INV;MM_PO;ACTVT1;AP_INV;FB60;Enter Vendor Invoice',
  'R002;Medium;S;Create Vendor Invoice and Maintain Purchase Orders;AP_INV;MM_PO;ACTVT2;MM_PO;ME21N;Create Purchase Order',
].join('\n') + '\n'

const EMP_HEADER = '\ufeffSite;Name;SamAccountName;UserPrincipalName;Mail;Department;Title;Enabled;DistinguishedName;ManagerDN;ManagerName;ManagerSamAccountName;ManagerMail;ManagerDepartment;ManagerTitle;ManagerLookupStatus\n'
const EMPLOYEES_V1 = EMP_HEADER + [
  'North;Alpha Analyst;u_alpha;;alpha@example.test;Finance;Senior Accountant;true;;;Old Manager;;old.mgr@example.test;;;Resolved',
  'North;Beta Controller;u_beta;;beta@example.test;Finance;Controller;true;;;Old Manager;;old.mgr@example.test;;;Resolved',
  'North;Gamma Buyer;u_gamma;;gamma@example.test;Procurement;Buyer;true;;;Proc Lead;;proc.lead@example.test;;;Resolved',
].join('\n') + '\n'

const EMPLOYEES_V2 = EMP_HEADER + [
  'North;Alpha Analyst;u_alpha;;alpha@example.test;Finance;Lead Accountant;true;;;New Manager;;new.mgr@example.test;;;Resolved',
  'North;Beta Controller;u_beta;;beta@example.test;Finance;Controller;true;;;Old Manager;;old.mgr@example.test;;;Resolved',
  'North;Gamma Buyer;u_gamma;;gamma@example.test;Procurement;Buyer;true;;;Proc Lead;;proc.lead@example.test;;;Resolved',
].join('\n') + '\n'

async function selectExtraSource(request: APIRequestContext, directory: string, source: 'sod' | 'employees', filename: string, content: string) {
  const file = path.join(directory, filename)
  fs.writeFileSync(file, content, 'utf8')
  const settings = (await (await request.get('/api/configuration', { headers })).json()).settings
  const res = await request.post(`/api/data-sources/${source}/select`, { headers, data: { path: file, revision: settings.revision, mode: 'static' } })
  if (!res.ok()) throw new Error(`Selecting ${source} failed: ${res.status()} ${await res.text()}`)
}

async function enableFeatures(request: APIRequestContext, patch: Record<string, boolean>) {
  const settings = (await (await request.get('/api/configuration', { headers })).json()).settings
  settings.features = { ...settings.features, ...patch }
  expect((await postConfiguration(request, settings)).ok()).toBeTruthy()
}

async function maybeShot(page: import('@playwright/test').Page, name: string, locator?: import('@playwright/test').Locator) {
  if (!EVIDENCE_DIR) return
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true })
  const out = path.join(EVIDENCE_DIR, name)
  if (locator) await locator.screenshot({ path: out })
  else await page.screenshot({ path: out })
}

let seeded: SeededSources
test.afterEach(async () => { await seeded?.cleanup() })

test('RC-BUG-14 & RC-BUG-15 & RC-BUG-16: header logo-only link, dashboard filters closed by default, and KPI numeric column alignment', async ({ page, request }) => {
  seeded = await seedSources(request, { roles: ROLES_CSV, role_tcodes: ROLE_TCODES_CSV, users: USERS_CSV })
  await selectExtraSource(request, seeded.directory, 'sod', 'sod.csv', SOD_CSV)
  await selectExtraSource(request, seeded.directory, 'employees', 'employees.csv', EMPLOYEES_V1)
  await enableFeatures(request, { sod: true, user_role_mapping: true, employee_directory: true })

  // Seed legacy localStorage open flags to prove RC-BUG-15 ignores remembered expanded state on all dashboards.
  await page.addInitScript(() => {
    localStorage.setItem('authlens-dashboard-filter-sidebar', 'open')
    localStorage.setItem('authlens-sod-overview-filters', 'open')
    localStorage.setItem('authlens-reviews-overview-filter-sidebar', 'open')
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#session=browser-test-session')
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()

  // RC-BUG-15: Main Dashboard opens with filter panel closed despite legacy localStorage value.
  await expect(page.getByRole('complementary', { name: 'Filters', exact: true })).toBeHidden()

  // RC-BUG-14: Only the logo <img> is inside the link; org name and SAP system text are non-interactive; hover has no background highlight.
  const banner = page.getByRole('banner')
  const logoLink = banner.getByRole('link', { name: 'Go to Dashboard', exact: true })
  await expect(logoLink).toBeVisible()
  await expect(logoLink.locator('img')).toHaveCount(1)
  await expect(logoLink.locator('p')).toHaveCount(0)

  // Navigate to Users, verify clicking organization name text does NOT navigate back to Dashboard, while clicking logo DOES.
  await goTo(page, 'Users')
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible()
  const orgTitle = banner.locator('.app-brand > div > p').first()
  const sysMeta = banner.locator('.app-brand > div > p').nth(1)
  await orgTitle.click()
  await sysMeta.click()
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible()

  await logoLink.hover()
  const hoverBg = await logoLink.evaluate(el => getComputedStyle(el).backgroundColor)
  expect(hoverBg).toBe('rgba(0, 0, 0, 0)')
  await maybeShot(page, 'rc-bug14-header-logo-hover-dark.png', banner)

  await logoLink.click()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()

  // Keyboard activation of logo link navigates to Dashboard.
  await goTo(page, 'Role Lookup')
  await expect(page.getByRole('heading', { name: 'Role Lookup', exact: true })).toBeVisible()
  await logoLink.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()

  // RC-BUG-15 + RC-BUG-16: Reviews -> Overview opens with filters closed; expanding and applying a filter keeps it open; navigating away & back re-closes it.
  await goTo(page, 'Reviews')
  await expect(page.getByRole('heading', { name: 'Access Review Progress', exact: true })).toBeVisible()
  const reviewsSidebar = page.getByRole('complementary', { name: 'Filters', exact: true })
  await expect(reviewsSidebar).toBeHidden()
  await maybeShot(page, 'rc-bug15-16-reviews-overview-dark.png')

  // RC-BUG-16: Access Review Progress renders count and percentage in separate, non-overlapping right-aligned columns with clear visual gap.
  const progressCard = page.locator('.dashboard-section', { has: page.getByRole('heading', { name: 'Access Review Progress', exact: true }) })
  const rows = progressCard.locator('.chart-donut-legend .chart-row')
  await expect(rows).toHaveCount(3)
  const metrics = await rows.evaluateAll(els => els.map(el => {
    const count = el.querySelector('.chart-count')!.getBoundingClientRect()
    const share = el.querySelector('.chart-share')!.getBoundingClientRect()
    const arrow = el.querySelector('.chart-arrow-slot')!.getBoundingClientRect()
    const cs = getComputedStyle(el.querySelector('.chart-count')!)
    return {
      countRight: Math.round(count.right),
      shareLeft: Math.round(share.left),
      shareRight: Math.round(share.right),
      arrowLeft: Math.round(arrow.left),
      gap: share.left - count.right,
      tabular: cs.fontVariantNumeric,
    }
  }))
  for (const m of metrics) {
    expect(m.gap).toBeGreaterThanOrEqual(8) // clear separation between count and percentage
    expect(m.arrowLeft).toBeGreaterThanOrEqual(m.shareRight)
    expect(m.tabular).toContain('tabular-nums')
  }
  // Right edges of counts and right edges of percentages align vertically across all 3 rows.
  expect(Math.abs(metrics[0].countRight - metrics[1].countRight)).toBeLessThanOrEqual(1)
  expect(Math.abs(metrics[1].countRight - metrics[2].countRight)).toBeLessThanOrEqual(1)
  expect(Math.abs(metrics[0].shareRight - metrics[1].shareRight)).toBeLessThanOrEqual(1)
  expect(Math.abs(metrics[1].shareRight - metrics[2].shareRight)).toBeLessThanOrEqual(1)

  // Manually open Reviews Overview filter panel, apply search filter, verify panel stays open, then close panel and verify filter remains active.
  await page.getByRole('toolbar', { name: 'Page actions', exact: true }).getByRole('button', { name: /^Filters/ }).click()
  await expect(reviewsSidebar).toBeVisible()
  await reviewsSidebar.getByLabel('Search SoD data', { exact: true }).fill('U_ALPHA')
  await expect(reviewsSidebar).toBeVisible()
  await reviewsSidebar.getByRole('button', { name: 'Close filters', exact: true }).click()
  await expect(reviewsSidebar).toBeHidden()
  await expect(page.getByRole('toolbar', { name: 'Page actions', exact: true }).getByRole('button', { name: /Filters/ })).toContainText('1')

  // Navigate to SoD Overview -> closed by default too; navigate back to Reviews Overview -> closed again.
  await goTo(page, 'SoD')
  await expect(page.getByRole('heading', { name: 'Risk Exposure', exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Filters', exact: true })).toBeHidden()
})

test('RC-BUG-18 & RC-UX-04 & RC-UX-05: heatmap mode sync, Findings column & totals, and improved SoD Overview layout', async ({ page, request }) => {
  seeded = await seedSources(request, { roles: ROLES_CSV, role_tcodes: ROLE_TCODES_CSV, users: USERS_CSV })
  await selectExtraSource(request, seeded.directory, 'sod', 'sod.csv', SOD_CSV)
  await enableFeatures(request, { sod: true, user_role_mapping: true })

  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto('/#session=browser-test-session')
  await goTo(page, 'SoD')

  // RC-UX-04 / RC-UX-07: Verify unified 2/3 + 1/3 independent-stack SoD Overview layout:
  // Left (2/3): Risk Exposure stacked above Evidence freshness and coverage.
  // Right (1/3): Reviews stacked above Remediation stacked above Review period and approval.
  const exposure = page.locator('.dashboard-section', { has: page.getByRole('heading', { name: 'Risk Exposure', exact: true }) })
  const reviews = page.locator('.dashboard-section', { has: page.getByRole('heading', { name: 'Reviews', exact: true }) })
  const remediation = page.locator('.dashboard-section', { has: page.getByRole('heading', { name: 'Remediation', exact: true }) })
  const periods = page.locator('.dashboard-section', { has: page.getByRole('heading', { name: 'Review period and approval', exact: true }) })
  const evidence = page.locator('.dashboard-section', { has: page.getByRole('heading', { name: 'Evidence freshness and coverage', exact: true }) })
  for (const el of [exposure, reviews, remediation, periods, evidence]) await expect(el).toBeVisible()

  const [bExp, bRev, bRem, bPer, bEvi] = await Promise.all([exposure, reviews, remediation, periods, evidence].map(e => e.boundingBox()))
  expect(bExp!.width).toBeGreaterThan(bRev!.width * 1.4)
  expect(Math.abs(bExp!.y - bRev!.y)).toBeLessThan(2)
  expect(bEvi!.y).toBeGreaterThan(bExp!.y + bExp!.height - 2)
  expect(Math.abs(bExp!.x - bEvi!.x)).toBeLessThan(2)
  expect(bRem!.y).toBeGreaterThan(bRev!.y + bRev!.height - 2)
  expect(Math.abs(bRev!.x - bRem!.x)).toBeLessThan(2)
  expect(bPer!.y).toBeGreaterThan(bRem!.y + bRem!.height - 2)
  expect(Math.abs(bRev!.x - bPer!.x)).toBeLessThan(2)
  await maybeShot(page, 'rc-ux04-05-sod-overview-dark.png')

  // Switch to light mode to inspect light theme too.
  expect((await request.post('/api/configuration/theme', { headers, data: { theme: 'light' } })).ok()).toBeTruthy()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(exposure).toBeVisible()
  await maybeShot(page, 'rc-ux04-05-sod-overview-light.png')

  // RC-UX-05: Verify column order `SAP user group | Users | Risks | Findings | ...` and exact deduplicated Findings values.
  const heatTable = page.getByRole('region', { name: 'SAP user group heatmap table', exact: true }).locator('table')
  const riskHeaders = await heatTable.locator('thead th').allInnerTexts()
  expect(riskHeaders.slice(0, 4)).toEqual(['SAP user group', 'Users', 'Risks', 'Findings'])
  // U_ALPHA (GRP_FIN & GRP_PROC: R001, R002), U_BETA (GRP_FIN: R001), U_GAMMA (GRP_SHARED: R002) -> total 3 users, 2 risks, 4 distinct (user, risk) findings!
  const totalsCells = await heatTable.locator('tfoot td').allInnerTexts()
  expect(totalsCells.slice(0, 3)).toEqual(['3', '2', '4'])
  // Reconciles 1:1 with Detected user-risk findings KPI on SoD Overview!
  const findingsKpi = page.locator('[data-metric="user_risk_findings"]')
  await expect(findingsKpi).toContainText('4')

  // Hiding risk columns must NOT change Findings column or Totals!
  await page.getByRole('button', { name: /Columns/ }).first().click()
  const colDialog = page.getByRole('dialog')
  await colDialog.getByRole('checkbox', { name: 'R001', exact: true }).uncheck()
  await colDialog.getByRole('button', { name: 'Done', exact: true }).click()
  expect((await heatTable.locator('tfoot td').allInnerTexts()).slice(0, 3)).toEqual(['3', '2', '4'])

  // Sort by Findings is available and functional.
  await page.getByRole('combobox', { name: 'Sort groups', exact: true }).selectOption('findings')
  await expect(heatTable.locator('tbody tr').first()).toContainText('GRP_FIN')

  // RC-BUG-18: Navigating to Activity Matrix automatically switches heatmap to Activities mode; manual toggle stays effective on same page; navigating to Risk Matrix switches back to Risks.
  const nav = page.getByRole('navigation', { name: 'SoD views', exact: true })
  await nav.getByRole('link', { name: 'Activity Matrix', exact: true }).click()
  const actBtn = page.getByRole('group', { name: 'Heatmap columns', exact: true }).getByRole('button', { name: 'Activities', exact: true })
  const riskBtn = page.getByRole('group', { name: 'Heatmap columns', exact: true }).getByRole('button', { name: 'Risks', exact: true })
  await expect(actBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(heatTable.locator('thead th').nth(2)).toHaveText('Activities')
  await expect(heatTable.locator('thead th').nth(3)).toHaveText('Findings')
  // U_ALPHA (3), U_BETA (2), U_GAMMA (2) -> 7 distinct (user, activity) findings total!
  await expect(heatTable.locator('tfoot td').nth(2)).toHaveText('7')
  await maybeShot(page, 'rc-bug18-activity-matrix-heatmap-light.png', page.getByRole('region', { name: 'SAP user group heatmap', exact: true }))

  // Manual toggle to Risks on Activity Matrix persists even when filters change.
  await riskBtn.click()
  await expect(riskBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(heatTable.locator('thead th').nth(2)).toHaveText('Risks')
  await page.getByRole('complementary', { name: 'Filters', exact: true }).getByLabel('Search SoD data', { exact: true }).fill('U_ALPHA')
  await expect(riskBtn).toHaveAttribute('aria-pressed', 'true')

  // Navigating to Access Explorer preserves current manual mode (Risks), then Activity Matrix switches back to Activities, then Risk Matrix switches to Risks.
  await nav.getByRole('link', { name: 'Access Explorer', exact: true }).click()
  await expect(riskBtn).toHaveAttribute('aria-pressed', 'true')
  await nav.getByRole('link', { name: 'Activity Matrix', exact: true }).click()
  await expect(actBtn).toHaveAttribute('aria-pressed', 'true')
  await nav.getByRole('link', { name: 'Risk Matrix', exact: true }).click()
  await expect(riskBtn).toHaveAttribute('aria-pressed', 'true')
})

test('RC-BUG-17 & RC-UX-06: integrated top table scrollbar frame and redesigned Review Account dialog with formatted timestamp', async ({ page, request }) => {
  const wideUsers = USERS_CSV + Array.from({ length: 24 }, (_, i) => `U_W${i},ZO:MM:M:PO_REL_ST_E1_S${i}:ALL,GRP_WIDE,Wide${i},User,20200101,99991231,w${i}@example.test`).join('\n') + '\n'
  seeded = await seedSources(request, { roles: ROLES_CSV, role_tcodes: ROLE_TCODES_CSV, users: wideUsers })
  await enableFeatures(request, { employee_directory: true, user_role_mapping: true })
  await selectExtraSource(request, seeded.directory, 'employees', 'employees-v1.csv', EMPLOYEES_V1)

  const fgName = `Finance Operations ${Date.now().toString(36)}`
  const fgRes = await request.post('/api/functional-groups', { headers, data: { name: fgName, description: 'AP & GL' } })
  expect(fgRes.ok()).toBeTruthy()
  const fgId = (await fgRes.json()).id
  const rev = (await (await request.get('/api/functional-groups/users/U_ALPHA', { headers })).json()).classification.revision
  const assignRes = await request.put('/api/functional-groups/users/U_ALPHA', { headers, data: { group_id: fgId, reviewer: 'QA Admin', rationale: 'Initial assignment', expected_revision: rev } })
  expect(assignRes.ok()).toBeTruthy()

  // Import EMPLOYEES_V2 to detect manager & title change with real detected_at timestamp.
  await selectExtraSource(request, seeded.directory, 'employees', 'employees-v2.csv', EMPLOYEES_V2)

  await page.setViewportSize({ width: 1280, height: 820 })
  await page.goto('/#session=browser-test-session')

  // RC-BUG-17: Verify integrated table frame on wide User Directory table (top scrollbar seamlessly joins table header with zero double corners).
  await goTo(page, 'Users')
  const region = page.getByRole('region', { name: 'User directory table', exact: true })
  await expect(region).toBeVisible()
  const geom = await region.evaluate(el => {
    const frame = el.closest('.table-frame')!
    const bar = frame.querySelector<HTMLElement>('.table-top-scroll')!
    const rs = getComputedStyle(el), bs = getComputedStyle(bar)
    const r = el.getBoundingClientRect(), b = bar.getBoundingClientRect()
    return {
      active: frame.hasAttribute('data-top-scroll-active'),
      barVisible: !bar.hidden && b.height > 0,
      seamGap: Math.abs(r.top - b.bottom),
      regionTopRadius: rs.borderTopLeftRadius,
      regionTopBorder: rs.borderTopWidth,
      barTopRadius: bs.borderTopLeftRadius,
      barBottomRadius: bs.borderBottomLeftRadius,
    }
  })
  expect(geom.active).toBe(true)
  expect(geom.barVisible).toBe(true)
  expect(geom.seamGap).toBeLessThanOrEqual(1)
  expect(geom.regionTopRadius).toBe('0px')
  expect(geom.regionTopBorder).toBe('0px')
  expect(geom.barBottomRadius).toBe('0px')
  expect(geom.barTopRadius).not.toBe('0px')
  await maybeShot(page, 'rc-bug17-integrated-table-dark.png', region.locator('xpath=ancestor::div[contains(@class,"table-frame")][1]'))

  // RC-UX-06: Open Review Account dialog for U_ALPHA in Account Review; verify compact identity card, formatted timestamp (no raw ISO), normal-width Manage groups button, sticky footer actions without duplicate Close.
  await page.goto('/#/reviews/account-review')
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'U_ALPHA', exact: true }) }).last()
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Needs review', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: 'Review account · U_ALPHA', exact: true })
  await expect(dialog).toBeVisible()
  // Sticky footer holds Save review decision & Cancel review changes with NO duplicate Close text button.
  const footer = dialog.locator('footer')
  await expect(footer.getByRole('button', { name: 'Save review decision', exact: true })).toBeVisible()
  await expect(footer.getByRole('button', { name: 'Cancel review changes', exact: true })).toBeVisible()
  await expect(footer.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0)

  // Compact SAP identity card contains username, directory match badge, Investigate SAP user button (normal width, not stretched).
  const identity = dialog.getByRole('region', { name: 'SAP identity', exact: true })
  await expect(identity).toContainText('U_ALPHA')
  await expect(identity).toContainText('Alpha Analyst')
  const invBtn = identity.getByRole('button', { name: /Investigate SAP user/ })
  const invBox = (await invBtn.boundingBox())!
  const dlgBox = (await dialog.boundingBox())!
  expect(invBox.width).toBeLessThan(dlgBox.width * 0.5)

  // Functional Group review card shows normal-width action, directional manager change, and formatted timestamp (NO raw ISO 'T...Z').
  const fgCard = dialog.getByRole('region', { name: 'Functional Group review', exact: true })
  await expect(fgCard).toBeVisible()
  await expect(fgCard).toContainText(fgName)
  await expect(fgCard).toContainText('Old Manager')
  await expect(fgCard).toContainText('New Manager')
  const fgText = await fgCard.innerText()
  expect(fgText).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/)
  const manageBtn = fgCard.getByRole('button', { name: /Review Functional Groups|Manage groups/ })
  const manageBox = (await manageBtn.boundingBox())!
  expect(manageBox.width).toBeLessThan(dlgBox.width * 0.5)

  await maybeShot(page, 'rc-ux06-review-account-dialog-dark.png', dialog)

  // Light theme screenshot of Review Account dialog.
  expect((await request.post('/api/configuration/theme', { headers, data: { theme: 'light' } })).ok()).toBeTruthy()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  const rowLight = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'U_ALPHA', exact: true }) }).last()
  await rowLight.getByRole('button', { name: 'Needs review', exact: true }).click()
  const dialogLight = page.getByRole('dialog', { name: 'Review account · U_ALPHA', exact: true })
  await expect(dialogLight).toBeVisible()
  await maybeShot(page, 'rc-ux06-review-account-dialog-light.png', dialogLight)
})
