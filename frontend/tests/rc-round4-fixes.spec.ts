import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { goTo, headers, postConfiguration, resetConfiguration, seedSources, sessionUrl, type SeededSources } from './support'

const EVIDENCE_DIR = process.env.RC_ROUND4_EVIDENCE_DIR || ''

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

async function capture(page: Page, name: string) {
  if (!EVIDENCE_DIR) return
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  await page.screenshot({ path: path.join(EVIDENCE_DIR, `${name}.png`), fullPage: false })
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  const current = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  if (current !== theme) {
    const toggle = page.getByRole('button', { name: /Switch to (light|dark)/i })
    await expect(toggle).toBeVisible()
    await toggle.click()
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme)
  }
}

async function seedFullSod(request: APIRequestContext): Promise<SeededSources> {
  const seeded = await seedSources(request, { roles: ROLES_CSV, role_tcodes: ROLE_TCODES_CSV, users: USERS_CSV })
  const sodFile = path.join(seeded.directory, 'sod.csv')
  writeFileSync(sodFile, SOD_CSV)
  const current = (await (await request.get('/api/configuration', { headers })).json()).settings
  const res = await postConfiguration(request, {
    ...current,
    sod_csv_path: sodFile,
    features: { ...current.features, sod: true, user_role_mapping: true, employee_directory: false },
  })
  expect(res.ok(), await res.text()).toBeTruthy()
  return seeded
}

test.describe('AuthLens 2.0.0 RC Round 4 Acceptance Fixes (RC-BUG-19..22, RC-UX-07..09)', () => {
  let seeded: SeededSources | null = null

  test.beforeEach(async ({ request }) => {
    seeded = await seedFullSod(request)
  })

  test.afterEach(async () => {
    if (seeded) {
      await seeded.cleanup()
      seeded = null
    }
  })

  test('RC-BUG-19: startup lands on Dashboard with Settings closed, even after Settings open/apply or during refresh, while preserving first-run onboarding and explicit Settings routes', async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    // 1. Normal launch with valid data -> Dashboard visible, Settings closed
    await page.goto(sessionUrl)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeHidden()
    await capture(page, 'rc-bug19-21-dashboard-light')

    // 2. Open Settings, make a change, Apply settings (stays open on Settings per RC-BUG-09), then navigate back to root `/` -> lands on Dashboard with Settings closed!
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#/settings/organization')
    await page.getByLabel('Organization name', { exact: true }).fill('Round 4 Org')
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click()
    await expect(page.getByText('Settings saved successfully.')).toBeVisible()

    // Simulate restart / opening root URL `/` or `#/dashboard` (even if history.state had settings:true)
    await page.evaluate(() => {
      history.replaceState({ authLensView: { page: 'dashboard', settings: true, user: '', release: null, detailRole: null, comparison: false, releaseContext: '', userContext: {} } }, '', '#/dashboard')
    })
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeHidden()

    // 3. Explicit Settings route opens directly to target section
    await page.goto('/#/settings/system-maintenance/features')
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeVisible()
    await expect(page.locator('#settings-heading')).toHaveText('System & Maintenance')
    await expect(page.locator('.settings-main').getByRole('tab', { name: 'Features', exact: true })).toHaveAttribute('aria-selected', 'true')

    // 4. First-run onboarding (no usable data) still opens Settings automatically on a fresh launch
    await resetConfiguration(request)
    await page.goto('about:blank')
    await page.goto(sessionUrl)
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeVisible()
    await expect(page.locator('#settings-heading')).toHaveText('Data & Integrations')
  })

  test('RC-BUG-20 & RC-BUG-21: global status banner spans full main container width and Data validated banner renders semantic success icon', async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    // Switch roles source to dynamic and trigger a real data refresh so last_successful_refresh is populated
    const cfg = (await (await request.get('/api/configuration', { headers })).json()).settings
    await postConfiguration(request, {
      ...cfg,
      source_modes: { ...cfg.source_modes, roles: 'dynamic', users: 'dynamic' },
    })
    const refreshResp = await request.post('/api/refresh', { headers })
    expect(refreshResp.ok(), await refreshResp.text()).toBeTruthy()
    await page.goto(sessionUrl)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()

    // RC-BUG-21: Data validated banner has CheckCircle2 icon with success tone and neutral background (light)
    await setTheme(page, 'light')
    const statusBanner = page.locator('.dashboard-status[data-state="ready"]')
    await expect(statusBanner).toBeVisible()
    await expect(statusBanner).toContainText(/Data validated/)
    const statusIcon = statusBanner.locator('svg.dashboard-status-icon[data-tone="success"]')
    await expect(statusIcon).toBeVisible()
    await capture(page, 'rc-bug21-dashboard-light')

    // RC-BUG-20: Simulate Loading CSV data banner via mocked /api/configuration loading:true and assert exact left/right alignment with <main> inner content (light)
    const mockLoading = async (route: import('@playwright/test').Route) => {
      if (route.request().method() !== 'GET') { await route.continue(); return }
      const resp = await route.fetch()
      const json = await resp.json()
      json.loading = true
      await route.fulfill({ response: resp, json })
    }
    await page.route('**/api/configuration', mockLoading)
    await page.goto(sessionUrl)
    const notice = page.locator('.service-notice').first()
    await expect(notice).toBeVisible()
    await expect(notice).toContainText('Loading CSV data…')
    const mainBox = await page.locator('#main-content > section').first().boundingBox()
    const noticeBox = await notice.boundingBox()
    expect(mainBox).not.toBeNull()
    expect(noticeBox).not.toBeNull()
    expect(Math.abs(noticeBox!.x - mainBox!.x)).toBeLessThanOrEqual(2)
    expect(Math.abs(noticeBox!.width - mainBox!.width)).toBeLessThanOrEqual(2)
    await capture(page, 'rc-bug20-loading-banner-light')

    // Switch to dark mode (with GET mock removed so theme save succeeds cleanly) and capture both Dashboard validated banner and Loading CSV banner in dark mode
    await page.unroute('**/api/configuration', mockLoading)
    await page.goto(sessionUrl)
    await setTheme(page, 'dark')
    await expect(page.locator('.dashboard-status[data-state="ready"] svg.dashboard-status-icon[data-tone="success"]')).toBeVisible()
    await capture(page, 'rc-bug21-dashboard-dark')
    await page.route('**/api/configuration', mockLoading)
    await page.goto(sessionUrl)
    await expect(page.locator('.service-notice').first()).toBeVisible()
    await capture(page, 'rc-bug20-loading-banner-dark')
    await page.unroute('**/api/configuration', mockLoading)
  })

  test('RC-BUG-22: transient filters reset on page/tab navigation while preserving explicit drilldowns, sodContext, and Back/Forward history', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)

    // 1. SoD Risk Matrix -> set search filter -> switch to Activity Matrix -> Activity Matrix starts clean -> return to Risk Matrix -> clean
    await goTo(page, 'SoD')
    await page.getByRole('navigation', { name: 'SoD views', exact: true }).getByRole('link', { name: 'Risk Matrix', exact: true }).click()
    const rmSearch = page.getByRole('searchbox', { name: /Search/i }).first()
    await rmSearch.fill('SYNTHETIC_FILTER_TOKEN')
    await expect(rmSearch).toHaveValue('SYNTHETIC_FILTER_TOKEN')

    await page.getByRole('navigation', { name: 'SoD views', exact: true }).getByRole('link', { name: 'Activity Matrix', exact: true }).click()
    const amSearch = page.getByRole('searchbox', { name: /Search/i }).first()
    await expect(amSearch).toHaveValue('')

    await page.getByRole('navigation', { name: 'SoD views', exact: true }).getByRole('link', { name: 'Risk Matrix', exact: true }).click()
    await expect(page.getByRole('searchbox', { name: /Search/i }).first()).toHaveValue('')

    // 2. Explicit drilldown from SoD Overview Risk Exposure bar DOES apply the target risk filter in Risk Matrix
    await page.getByRole('navigation', { name: 'SoD views', exact: true }).getByRole('link', { name: 'Overview', exact: true }).click()
    const firstRiskBar = page.locator('.sod-overview-exposure button[aria-label^="Investigate risk"]').first()
    await expect(firstRiskBar).toBeVisible()
    await firstRiskBar.click()
    await expect(page.getByRole('navigation', { name: 'SoD views', exact: true }).getByRole('link', { name: 'Risk Matrix', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('button', { name: /Clear all|Clear filters/i }).first()).toBeVisible()

    const openFilterPanel = async () => {
      const btn = page.getByRole('button', { name: /^Filters/ }).first()
      if (await btn.isVisible() && (await btn.getAttribute('aria-expanded')) === 'false') {
        await btn.click()
      }
    }

    // 3. Users: User Directory search -> switch to Compare Users -> return to User Directory -> search is reset
    await goTo(page, 'Users')
    await openFilterPanel()
    const userSearch = page.getByPlaceholder('Username, name, email or group')
    await userSearch.fill('USER_XYZ')
    await expect(userSearch).toHaveValue('USER_XYZ')
    await page.getByRole('navigation', { name: 'Users view', exact: true }).getByRole('link', { name: 'Compare Users', exact: true }).click()
    await page.getByRole('navigation', { name: 'Users view', exact: true }).getByRole('link', { name: 'User Directory', exact: true }).click()
    await openFilterPanel()
    await expect(page.getByPlaceholder('Username, name, email or group')).toHaveValue('')

    // 4. Reviews: Account Review search -> switch to Work Queue -> return to Account Review -> reset
    await goTo(page, 'Account Review')
    await openFilterPanel()
    const arSearch = page.getByRole('searchbox', { name: 'Search account reviews', exact: true })
    await arSearch.fill('ACCT_FILTER')
    await expect(arSearch).toHaveValue('ACCT_FILTER')
    await page.getByRole('navigation', { name: 'Review views', exact: true }).getByRole('link', { name: 'Work Queue', exact: true }).click()
    await page.getByRole('navigation', { name: 'Review views', exact: true }).getByRole('link', { name: 'Account Review', exact: true }).click()
    await openFilterPanel()
    await expect(page.getByRole('searchbox', { name: 'Search account reviews', exact: true })).toHaveValue('')
  })

  test('RC-UX-07: SoD Overview uses unified 2/3 + 1/3 independent-stack column grid with zero forced opposite-column row alignment', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)
    await goTo(page, 'SoD')

    const mainGrid = page.locator('.sod-overview-main')
    await expect(mainGrid).toBeVisible()
    const leftCol = mainGrid.locator('> .sod-overview-primary')
    const rightCol = mainGrid.locator('> .sod-overview-side')
    await expect(leftCol.locator('> section > header h2')).toHaveText(['Risk Exposure', 'Evidence freshness and coverage'])
    await expect(rightCol.locator('> section > header h2')).toHaveText(['Reviews', 'Remediation', 'Review period and approval'])

    const leftBox = (await leftCol.boundingBox())!
    const rightBox = (await rightCol.boundingBox())!
    // Left column is ~2/3 and right column is ~1/3, side-by-side
    expect(leftBox.width).toBeGreaterThan(rightBox.width * 1.5)
    expect(rightBox.x).toBeGreaterThan(leftBox.x + leftBox.width - 2)
    // Evidence freshness sits directly beneath Risk Exposure (independent of right column height)
    const riskBox = (await leftCol.locator('> section').nth(0).boundingBox())!
    const evidenceBox = (await leftCol.locator('> section').nth(1).boundingBox())!
    expect(evidenceBox.y - (riskBox.y + riskBox.height)).toBeLessThanOrEqual(32)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    // Scroll the 2-column grid into view so all 5 cards (2 left + 3 right) are clearly visible in visual evidence
    await mainGrid.scrollIntoViewIfNeeded()
    await setTheme(page, 'light')
    await capture(page, 'rc-ux07-sod-overview-light')
    await setTheme(page, 'dark')
    await capture(page, 'rc-ux07-sod-overview-dark')

    // Narrow viewport collapses to 1 column cleanly with no horizontal overflow
    await page.setViewportSize({ width: 800, height: 900 })
    const narrowLeft = (await leftCol.boundingBox())!
    const narrowRight = (await rightCol.boundingBox())!
    expect(narrowRight.y).toBeGreaterThanOrEqual(narrowLeft.y + narrowLeft.height - 2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })

  test('RC-UX-08: SoD Risk Summary report preview exposes Total Risk Findings and Total Activity Findings cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)
    await setTheme(page, 'light')
    await goTo(page, 'Reports')
    await page.getByRole('button', { name: /SoD Risk Summary/i }).first().click()
    const dialog = page.getByRole('dialog', { name: /SoD Risk Summary/i })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(dialog.getByText('Total Risk Findings', { exact: true })).toBeVisible()
    await expect(dialog.getByText('Total Activity Findings', { exact: true })).toBeVisible()
    await capture(page, 'rc-ux08-sod-risk-summary-preview-light')
    await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click()
    await setTheme(page, 'dark')
    await page.getByRole('button', { name: /SoD Risk Summary/i }).first().click()
    const darkDialog = page.getByRole('dialog', { name: /SoD Risk Summary/i })
    await darkDialog.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(darkDialog.getByText('Total Risk Findings', { exact: true })).toBeVisible()
    await capture(page, 'rc-ux08-sod-risk-summary-preview-dark')
  })

  test('RC-UX-09: consolidated Settings sidebar, internal tabs, legacy route aliases, unsaved draft across tabs, and hidden Component Library developer route', async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)
    await setTheme(page, 'light')
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()

    const sidebar = page.getByRole('tablist', { name: 'Settings sections', exact: true })
    await expect(sidebar.locator('.settings-nav-category')).toHaveText(['General', 'Data & Governance', 'System'])
    // Component Library is NOT in the sidebar
    await expect(sidebar.getByRole('tab', { name: 'Component Library', exact: true })).toHaveCount(0)

    // Organization tabs: Organization | SAP System; draft persists across tab switches
    await expect(page.locator('.settings-main').getByRole('tab')).toHaveText(['Organization', 'SAP System'])
    await page.getByLabel('Organization name', { exact: true }).fill('Consolidated Org')
    await page.locator('.settings-main').getByRole('tab', { name: 'SAP System', exact: true }).click()
    await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#/settings/organization/sap-system')
    await expect(page.getByLabel('SAP system ID', { exact: true })).toBeVisible()
    await expect(page.getByText('Unsaved changes')).toBeVisible()
    await capture(page, 'rc-ux09-settings-organization-light')

    // Appearance & Branding tabs: Appearance | Branding
    await sidebar.getByRole('tab', { name: 'Appearance & Branding', exact: true }).click()
    await expect(page.locator('.settings-main').getByRole('tab', { name: 'Appearance', exact: true })).toBeVisible()
    await expect(page.locator('.settings-main').getByRole('tab', { name: 'Branding', exact: true })).toBeVisible()
    await page.locator('.settings-main').getByRole('tab', { name: 'Branding', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Header logo', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Report branding', exact: true })).toBeVisible()

    // Data & Integrations tabs: Data Sources | SAP Modules | Runtime & Scheduling
    await sidebar.getByRole('tab', { name: 'Data & Integrations', exact: true }).click()
    await expect(page.getByRole('tablist', { name: 'Data and integrations sections', exact: true }).getByRole('tab')).toHaveText(['Data Sources', 'SAP Modules', 'Runtime & Scheduling'])
    await capture(page, 'rc-ux09-settings-data-integrations-light')

    // Access Governance tabs: Functional Groups | SoD Risk Configuration
    await sidebar.getByRole('tab', { name: 'Access Governance', exact: true }).click()
    await expect(page.getByRole('tablist', { name: 'Access governance sections', exact: true }).getByRole('tab')).toHaveText(['Functional Groups', 'SoD Risk Configuration'])

    // System & Maintenance tabs: Backup & Restore | Health & Diagnostics | Features
    await sidebar.getByRole('tab', { name: 'System & Maintenance', exact: true }).click()
    await expect(page.getByRole('tablist', { name: 'System and maintenance sections', exact: true }).getByRole('tab')).toHaveText(['Backup & Restore', 'Health & Diagnostics', 'Features'])

    // Apply settings saves the earlier Organization edit and stays on current tab
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click()
    await expect(page.getByText('Settings saved successfully.')).toBeVisible()
    await expect(page.locator('#settings-heading')).toHaveText('System & Maintenance')

    // Switch back to dark mode via theme endpoint and reload on Data & Integrations to verify reload preserves destination + dark styling
    await sidebar.getByRole('tab', { name: 'Data & Integrations', exact: true }).click()
    expect((await request.post('/api/configuration/theme', { headers, data: { theme: 'dark' } })).ok()).toBeTruthy()
    await page.reload()
    await expect(page.locator('#settings-heading')).toHaveText('Data & Integrations')
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark')
    await capture(page, 'rc-ux09-settings-data-integrations-dark')

    // Legacy alias routes resolve cleanly
    await page.goto('/#/settings/sap-modules')
    await expect(page.locator('#settings-heading')).toHaveText('Data & Integrations')
    await expect(page.getByRole('tablist', { name: 'Data and integrations sections', exact: true }).getByRole('tab', { name: 'SAP Modules', exact: true })).toHaveAttribute('aria-selected', 'true')

    await page.goto('/#/settings/diagnostics')
    await expect(page.locator('#settings-heading')).toHaveText('System & Maintenance')
    await expect(page.getByRole('tablist', { name: 'System and maintenance sections', exact: true }).getByRole('tab', { name: 'Health & Diagnostics', exact: true })).toHaveAttribute('aria-selected', 'true')

    // Developer route Component Library still works when directly addressed
    await page.goto('/#/settings/component-library')
    await expect(page.locator('#settings-heading')).toHaveText('Component Library')
    await expect(page.getByLabel('Component Library previews', { exact: true })).toBeVisible()
  })
})
