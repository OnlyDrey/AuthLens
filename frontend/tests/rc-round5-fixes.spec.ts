import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { goTo, headers, postConfiguration, seedSources, sessionUrl, type SeededSources } from './support'

const EVIDENCE_DIR = process.env.RC_ROUND5_EVIDENCE_DIR || ''

const LONG_ROLE_ENK = 'ZC:FI:ACCOUNTS_PAYABLE_INVOICE_PROCESSING_CLERK:ENK'
const LONG_ROLE_ENP = 'ZC:FI:ACCOUNTS_PAYABLE_INVOICE_BACKUP_SPECIALIST:ENP'
const LONG_ROLE_ENS = 'ZC:FI:AUTOMATIC_PAYMENT_RUN_EXECUTION_CONTROLLER:ENS'
const RELEASE_ROLE = 'ZO:MM:M:PR_REL_ST_E2_N1:ALL'
const OTHER_ROLE = 'Z_OTHER_SUPPORT_UTILITY_ROLE'

const ROLES_CSV = [
  'FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE',
  `FI,${LONG_ROLE_ENK},FI - Accounts Payable Invoice Processing Clerk ENK,ZS:FI:AP1,AP1,${LONG_ROLE_ENK},ZS:FI:AP1`,
  `FI,${LONG_ROLE_ENP},FI - Accounts Payable Invoice Backup Specialist ENP,ZS:FI:AP2,AP2,${LONG_ROLE_ENP},ZS:FI:AP2`,
  `FI,${LONG_ROLE_ENS},FI - Automatic Payment Run Execution Controller ENS,ZS:FI:PAY,PAY,${LONG_ROLE_ENS},ZS:FI:PAY`,
  `MM,${RELEASE_ROLE},MM - Purchase Requisition Release Strategy E2 N1,ZS:MM:REL,REL,${RELEASE_ROLE},ZS:MM:REL`,
  `BC,${OTHER_ROLE},BC - Basis Support Utility Role,ZS:BC:SUP,SUP,${OTHER_ROLE},ZS:BC:SUP`,
  // Add 105 extra FI roles so Role Lookup spans multiple pages (>100) for R5-10 verification
  ...Array.from({ length: 105 }, (_, i) => {
    const idx = String(i + 1).padStart(3, '0')
    return `FI,ZC:FI:BULK_CATALOGUE_ROLE_${idx}:ENK,FI - Bulk Catalogue Role ${idx},ZS:FI:B${idx},Bulk ${idx},ZC:FI:BULK_CATALOGUE_ROLE_${idx}:ENK,ZS:FI:B${idx}`
  }),
].join('\n') + '\n'

const ROLE_TCODES_CSV = [
  'EFFECTIVE_ROLE,TCODE,TTEXT',
  'ZS:FI:AP1,FB60,Enter Vendor Invoice',
  'ZS:FI:AP2,FB60,Enter Vendor Invoice',
  'ZS:FI:PAY,F110,Parameters for Automatic Payment',
  'ZS:MM:REL,ME54N,Release Purchase Requisition',
  'ZS:BC:SUP,SU53,Evaluate Authorization Check',
  ...Array.from({ length: 105 }, (_, i) => `ZS:FI:B${String(i + 1).padStart(3, '0')},FB03,Display Document`),
].join('\n') + '\n'

const USERS_CSV = [
  'USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,ROLE_VALID_FROM,ROLE_VALID_TO,EMAIL',
  `U_FIN01,${LONG_ROLE_ENK},GRP_FIN,Fina,Controller,20200101,99991231,fin01@example.test`,
  `U_FIN01,${LONG_ROLE_ENP},GRP_FIN,Fina,Controller,20200101,99991231,fin01@example.test`,
  `U_FIN01,${LONG_ROLE_ENS},GRP_FIN,Fina,Controller,20200101,99991231,fin01@example.test`,
  `U_FIN01,${RELEASE_ROLE},GRP_FIN,Fina,Controller,20200101,99991231,fin01@example.test`,
  `U_FIN01,${OTHER_ROLE},GRP_FIN,Fina,Controller,20200101,99991231,fin01@example.test`,
  `U_HR01,${LONG_ROLE_ENK},GRP_HR,Hanna,Specialist,20200101,99991231,hr01@example.test`,
  `U_HR01,${LONG_ROLE_ENS},GRP_HR,Hanna,Specialist,20200101,99991231,hr01@example.test`,
].join('\n') + '\n'

const SOD_CSV = [
  'RISK;CRITICITY;RISK_TYPE;RISK_TEXT;ACTVT1;ACTVT2;ACTIVITY_SLOT;ACTIVITY;TCODE;TTEXT',
  'R_AP_PAY;High;S;Enter Vendor Invoice and Execute Automatic Payment Run;ACT_AP_INV;ACT_PAY_RUN;ACTVT1;ACT_AP_INV;FB60;Enter Vendor Invoice',
  'R_AP_PAY;High;S;Enter Vendor Invoice and Execute Automatic Payment Run;ACT_AP_INV;ACT_PAY_RUN;ACTVT2;ACT_PAY_RUN;F110;Parameters for Automatic Payment',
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

test.describe('AuthLens 2.0.0 RC Round 5 Acceptance Verification (R5-01..R5-11)', () => {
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

  test('R5-04, R5-05, R5-06: Wider resizable review side panel displays full role names and shared Supporting Evidence for Activity overlap and Risk Review', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)
    await setTheme(page, 'light')

    // Open User Details for U_FIN01 and open the Review side panel
    await goTo(page, 'Users')
    await page.getByRole('link', { name: 'U_FIN01', exact: true }).first().click()
    const progressCard = page.getByRole('region', { name: 'Role review progress', exact: true })
    await expect(progressCard).toBeVisible()
    await progressCard.getByRole('button', { name: 'Open review', exact: true }).click()

    const panel = page.locator('.ui-side-panel-review')
    await expect(panel).toBeVisible()

    // R5-04: Verify larger default width (>= 800px), resize handle, expand button, and zero truncation of long role names with ENK/ENP/ENS suffixes
    const initialWidth = await panel.evaluate((el) => Math.round(el.getBoundingClientRect().width))
    expect(initialWidth).toBeGreaterThanOrEqual(820)
    await expect(panel.getByRole('separator', { name: 'Resize side panel' })).toBeVisible()
    await expect(panel.locator('.sod-assignment-role .role-identifier code', { hasText: LONG_ROLE_ENK }).first()).toBeVisible()
    await expect(panel.locator('.sod-assignment-role .role-identifier code', { hasText: LONG_ROLE_ENP }).first()).toBeVisible()
    await expect(panel.locator('.sod-assignment-role .role-identifier code', { hasText: LONG_ROLE_ENS }).first()).toBeVisible()

    // Verify full role code text does not clip behind ellipsis (text-overflow !== 'ellipsis' and scrollWidth <= clientWidth + 2)
    const codeMetrics = await panel.locator('.sod-assignment-role .role-identifier code').first().evaluate((el) => {
      const style = getComputedStyle(el)
      return { overflow: style.overflow, textOverflow: style.textOverflow, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }
    })
    expect(codeMetrics.textOverflow).not.toBe('ellipsis')
    expect(codeMetrics.scrollWidth).toBeLessThanOrEqual(codeMetrics.clientWidth + 2)

    await capture(page, 'r5-04-review-panel-long-roles-light')

    // Keyboard resize via accessible separator + expand button persistence
    const separator = panel.getByRole('separator', { name: 'Resize side panel' })
    await separator.focus()
    await page.keyboard.press('ArrowLeft')
    const widened = await panel.evaluate((el) => Math.round(el.getBoundingClientRect().width))
    expect(widened).toBeGreaterThan(initialWidth)
    const storedWidth = await page.evaluate(() => window.localStorage.getItem('authlens-review-panel-width'))
    expect(Number(storedWidth)).toBeGreaterThan(initialWidth)

    // R5-05: Switch to Activities tab, click actionable overlap indicator -> shared Supporting Evidence opens with both contributing roles
    await panel.getByRole('tab', { name: /^Activities/i }).click()
    const overlapButton = panel.getByRole('button', { name: /contributing roles for activity ACT_AP_INV/i })
    await expect(overlapButton).toBeVisible()
    await expect(overlapButton).toContainText('2 role assignments · overlapping')
    await expect(overlapButton).toHaveAttribute('aria-expanded', 'false')
    await overlapButton.click()
    await expect(overlapButton).toHaveAttribute('aria-expanded', 'true')

    const activityEvidence = panel.getByRole('region', { name: 'Supporting evidence for activity ACT_AP_INV' })
    await expect(activityEvidence).toBeVisible()
    await expect(activityEvidence).toContainText('2 contributing role assignments (2 distinct roles) · overlapping')
    await expect(activityEvidence).toContainText(LONG_ROLE_ENK)
    await expect(activityEvidence).toContainText(LONG_ROLE_ENP)
    await expect(activityEvidence).toContainText('Suffix: ENK')
    await expect(activityEvidence).toContainText('Suffix: ENP')
    await expect(activityEvidence).toContainText('FB60')
    await capture(page, 'r5-05-activity-overlap-evidence-light')

    // R5-06: Switch to Risks tab, open Supporting Evidence on R_AP_PAY -> shows conflict sides ACTVT1 & ACTVT2 with contributing roles & tcodes
    await panel.getByRole('tab', { name: /^Risks/i }).click()
    const riskEvidenceBtn = panel.getByRole('button', { name: /supporting evidence for risk R_AP_PAY/i })
    await expect(riskEvidenceBtn).toBeVisible()
    await riskEvidenceBtn.click()
    const riskEvidence = panel.getByRole('region', { name: 'Supporting evidence for risk R_AP_PAY' })
    await expect(riskEvidence).toBeVisible()
    await expect(riskEvidence).toContainText('Conflict side 1 (ACTVT1)')
    await expect(riskEvidence).toContainText('Conflict side 2 (ACTVT2)')
    await expect(riskEvidence).toContainText('ACT_AP_INV')
    await expect(riskEvidence).toContainText('ACT_PAY_RUN')
    await expect(riskEvidence).toContainText(LONG_ROLE_ENK)
    await expect(riskEvidence).toContainText(LONG_ROLE_ENP)
    await expect(riskEvidence).toContainText(LONG_ROLE_ENS)
    await expect(riskEvidence).toContainText('FB60')
    await expect(riskEvidence).toContainText('F110')
    await expect(riskEvidence).toContainText('not effective SAP authorization')
    await capture(page, 'r5-06-risk-supporting-evidence-light')

    // Close panel, switch to dark theme, reopen (confirming persisted width) and capture dark visual checks
    await panel.getByRole('button', { name: 'Close panel', exact: true }).click()
    await expect(panel).toBeHidden()
    await setTheme(page, 'dark')
    await progressCard.getByRole('button', { name: 'Open review', exact: true }).click()
    await expect(panel).toBeVisible()
    const reopenedWidth = await panel.evaluate((el) => Math.round(el.getBoundingClientRect().width))
    expect(reopenedWidth).toBe(widened)
    await capture(page, 'r5-04-review-panel-long-roles-dark')

    await panel.getByRole('tab', { name: /^Activities/i }).click()
    await panel.getByRole('button', { name: /contributing roles for activity ACT_AP_INV/i }).click()
    await expect(panel.getByRole('region', { name: 'Supporting evidence for activity ACT_AP_INV' })).toBeVisible()
    await capture(page, 'r5-05-activity-overlap-evidence-dark')

    await panel.getByRole('tab', { name: /^Risks/i }).click()
    await panel.getByRole('button', { name: /supporting evidence for risk R_AP_PAY/i }).click()
    await expect(panel.getByRole('region', { name: 'Supporting evidence for risk R_AP_PAY' })).toBeVisible()
    await capture(page, 'r5-06-risk-supporting-evidence-dark')
  })

  test('R5-08, R5-09, R5-02: Separate Business Roles & Release Roles progress with count-first Validated formatting and removable status chip', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)
    await setTheme(page, 'light')

    await goTo(page, 'Users')
    await page.getByRole('link', { name: 'U_FIN01', exact: true }).first().click()

    const progressCard = page.getByRole('region', { name: 'Role review progress', exact: true })
    await expect(progressCard).toBeVisible()

    // R5-08: Separate Business Roles reviewed and Release Roles reviewed sections
    const businessSection = progressCard.getByLabel('Business Roles reviewed', { exact: true })
    const releaseSection = progressCard.getByLabel('Release Roles reviewed', { exact: true })
    await expect(businessSection).toBeVisible()
    await expect(releaseSection).toBeVisible()
    await expect(businessSection).toContainText('0 / 3 reviewed')
    await expect(releaseSection).toContainText('0 / 1 reviewed')

    // R5-09: Count-first formatting with Validated (never Kept)
    await expect(businessSection).toContainText('0 - Validated')
    await expect(businessSection).toContainText('0 - Removal recommended')
    await expect(businessSection).toContainText('3 - Pending')
    await expect(progressCard).not.toContainText(/\bKept\b/)

    // Decide one Business Role as Keep -> Business section updates to 1 / 3 reviewed & "1 - Validated", Release remains 0 / 1!
    await progressCard.getByRole('button', { name: 'Open review', exact: true }).click()
    const panel = page.locator('.ui-side-panel-review')
    await expect(panel).toBeVisible()
    await panel.getByRole('button', { name: `Keep ${LONG_ROLE_ENK}`, exact: true }).click()
    await expect(businessSection).toContainText('1 / 3 reviewed')
    await expect(businessSection).toContainText('1 - Validated')
    await expect(businessSection).toContainText('2 - Pending')
    await expect(releaseSection).toContainText('0 / 1 reviewed')
    await expect(releaseSection).toContainText('1 - Pending')
    await panel.getByRole('button', { name: 'Close panel', exact: true }).click()

    // R5-02: Verify removable active Assignment status FilterChip in User Details
    await page.getByLabel('Assignment status', { exact: true }).selectOption('active')
    const statusChipRow = page.getByLabel('Active assignment status filter', { exact: true })
    await expect(statusChipRow).toBeVisible()
    await expect(statusChipRow).toContainText('Assignment status: Currently valid')
    await capture(page, 'r5-08-09-user-review-progress-light')

    await setTheme(page, 'dark')
    await capture(page, 'r5-08-09-user-review-progress-dark')

    await statusChipRow.getByRole('button', { name: 'Remove assignment status filter', exact: true }).click()
    await expect(statusChipRow).toHaveCount(0)
  })

  test('R5-10: Role Lookup Export all (N) exports every filtered role across pages and disables on empty results', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)
    await setTheme(page, 'light')

    await goTo(page, 'Role Lookup')
    // Total roles = 5 + 105 = 110 (spans 2 pages since page size is 100!)
    const exportBtn = page.getByRole('button', { name: /Export all \(110\)/i })
    await expect(exportBtn).toBeVisible()
    await expect(exportBtn).toBeEnabled()

    // Download full multi-page filtered set (110 roles)
    const [downloadAll] = await Promise.all([
      page.waitForEvent('download'),
      exportBtn.click(),
    ])
    const allPath = await downloadAll.path()
    expect(allPath).toBeTruthy()
    const allLines = readFileSync(allPath!, 'utf8').trim().split(/\r?\n/)
    expect(allLines.length).toBe(111) // 1 header + 110 roles (across both pages!)

    // Apply search filter matching 105 bulk roles -> count updates to 105 and CSV exports all 105
    const searchInput = page.getByLabel('Search roles by name or description', { exact: true })
    await searchInput.fill('BULK_CATALOGUE_ROLE')
    const exportFiltered = page.getByRole('button', { name: /Export all \(105\)/i })
    await expect(exportFiltered).toBeVisible()
    await capture(page, 'r5-10-role-lookup-export-light')

    await setTheme(page, 'dark')
    await capture(page, 'r5-10-role-lookup-export-dark')
    await setTheme(page, 'light')

    const [downloadFiltered] = await Promise.all([
      page.waitForEvent('download'),
      exportFiltered.click(),
    ])
    const filteredPath = await downloadFiltered.path()
    const filteredContent = readFileSync(filteredPath!, 'utf8')
    const filteredLines = filteredContent.trim().split(/\r?\n/)
    expect(filteredLines.length).toBe(106) // 1 header + 105 filtered roles
    expect(filteredContent).toContain('ZC:FI:BULK_CATALOGUE_ROLE_105:ENK')
    // Search remains intact after export
    await expect(searchInput).toHaveValue('BULK_CATALOGUE_ROLE')

    // 0 matching results -> Export all (0) disabled
    await searchInput.fill('ZZZ_NONEXISTENT_ROLE_9999')
    const exportZero = page.getByRole('button', { name: /Export all \(0\)/i })
    await expect(exportZero).toBeVisible()
    await expect(exportZero).toBeDisabled()
  })

  test('R5-11 & R5-07 & R5-01: Consolidated 6-destination Settings sidebar integrates SAP User Group access scope under Users & Security -> Users with zero legacy entries', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })

    // Simulate Server Accounts-mode admin session so Users & Security destination is mounted inside the exact same SettingsView
    let mockTheme: 'light' | 'dark' = 'dark'
    await page.route('**/api/auth/state', (route) => route.fulfill({ json: { provider: 'local-sessions', setup_required: false } }))
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        json: {
          id: 'adm1',
          username: 'admin',
          display_name: 'System Admin',
          role: 'administrator',
          enabled: true,
          revision: 0,
          last_login: Math.floor(Date.now() / 1000),
          theme: mockTheme,
          default_theme: 'dark',
          access_scope: 'all',
          access_groups: [],
          permissions: ['accounts', 'admin', 'approve', 'export', 'profile', 'read', 'review'],
        },
      }),
    )
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({
        json: {
          now: Math.floor(Date.now() / 1000),
          idle_enabled: true,
          idle_seconds: 1800,
          absolute_seconds: 43200,
          warning_seconds: 300,
          idle_expires_at: Math.floor(Date.now() / 1000) + 1800,
          absolute_expires_at: Math.floor(Date.now() / 1000) + 43200,
          expires_at: Math.floor(Date.now() / 1000) + 1800,
          reason: 'inactivity',
        },
      }),
    )
    await page.route('**/api/auth/users', (route) =>
      route.fulfill({
        json: {
          items: [
            { id: 'adm1', username: 'admin', display_name: 'System Admin', role: 'administrator', enabled: true, revision: 0, last_login: null, access_scope: 'all', access_groups: [] },
            { id: 'rev1', username: 'reviewer.fin', display_name: 'Finance Reviewer', role: 'reviewer', enabled: true, revision: 1, last_login: null, access_scope: 'selected', access_groups: ['GRP_FIN'] },
            { id: 'vw1', username: 'viewer.none', display_name: 'Pending Viewer', role: 'viewer', enabled: true, revision: 0, last_login: null, access_scope: 'none', access_groups: [] },
          ],
        },
      }),
    )
    await page.route('**/api/auth/sap-user-groups', (route) =>
      route.fulfill({ json: { items: ['GRP_FIN', 'GRP_HR', 'GRP_IT'], active_groups: ['GRP_FIN', 'GRP_HR', 'GRP_IT'], unmatched_assigned_groups: [], loaded: true } }),
    )
    await page.route('**/api/auth/audit', (route) => route.fulfill({ json: { items: [] } }))
    await page.route('**/api/auth/migration', (route) => route.fulfill({ json: { items: [] } }))
    await page.route('**/api/auth/preferences/theme', (route) => {
      const payload = route.request().postDataJSON() as { theme?: 'light' | 'dark' } | null
      if (payload?.theme === 'light' || payload?.theme === 'dark') mockTheme = payload.theme
      return route.fulfill({ json: { theme: mockTheme } })
    })

    await page.goto(sessionUrl)
    await setTheme(page, 'light')
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()

    const settingsNav = page.getByRole('tablist', { name: 'Settings sections', exact: true })
    await expect(settingsNav).toBeVisible()

    // R5-11: Exact consolidated Round 4 Settings sidebar (6 grouped destinations + About AuthLens footer utility); zero legacy entries!
    const navTabs = settingsNav.getByRole('tab')
    await expect(navTabs).toHaveCount(7)
    await expect(navTabs).toHaveText([
      'Organization',
      'Appearance & Branding',
      'Data & Integrations',
      'Users & Security',
      'Access Governance',
      'System & Maintenance',
      'About AuthLens',
    ])
    for (const legacyLabel of ['Data Sources', 'SAP Modules', 'Runtime & Scheduling', 'Functional Groups', 'SoD Risk Configuration', 'Backup & Restore', 'Health & Diagnostics', 'Features', 'Component Library']) {
      await expect(settingsNav.getByRole('tab', { name: legacyLabel, exact: true })).toHaveCount(0)
    }

    // Open Users & Security -> Users and verify SAP user scope column + Create/Edit user dialog controls
    await settingsNav.getByRole('tab', { name: 'Users & Security', exact: true }).click()
    const usersTable = page.getByRole('table', { name: 'Application accounts' })
    await expect(usersTable).toBeVisible()
    await expect(usersTable).toContainText('SAP user scope')
    await expect(usersTable).toContainText('All SAP User Groups')
    await expect(usersTable).toContainText('Selected (1)')
    await expect(usersTable).toContainText('GRP_FIN')
    await expect(usersTable).toContainText('No SAP user access')
    await capture(page, 'r5-07-11-settings-users-scope-light')

    // Open Create user dialog -> new non-admin defaults to "No SAP user access"; switching to "Selected SAP User Groups" requires >= 1 group
    await page.getByRole('button', { name: 'Create user', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Create application user' })
    await expect(dialog).toBeVisible()
    const scopeSelect = dialog.getByRole('combobox', { name: 'SAP User Group access scope', exact: true })
    await expect(scopeSelect).toHaveValue('none')
    await scopeSelect.selectOption('selected')
    await expect(dialog.getByText(/Select at least one SAP User Group/i)).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Save user', exact: true })).toBeDisabled()
    await capture(page, 'r5-07-create-user-scope-dialog-light')

    // Close dialog, exit settings, toggle dark theme, return to Users & Security and capture dark visual checks
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole('button', { name: 'Back to AuthLens', exact: true }).click()
    await setTheme(page, 'dark')
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await settingsNav.getByRole('tab', { name: 'Users & Security', exact: true }).click()
    await expect(usersTable).toBeVisible()
    await capture(page, 'r5-07-11-settings-users-scope-dark')

    await page.getByRole('button', { name: 'Create user', exact: true }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('combobox', { name: 'SAP User Group access scope', exact: true }).selectOption('selected')
    await capture(page, 'r5-07-create-user-scope-dialog-dark')
  })
})
