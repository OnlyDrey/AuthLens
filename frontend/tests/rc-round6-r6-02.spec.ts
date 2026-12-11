import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { goTo, headers, postConfiguration, seedSources, sessionUrl, type SeededSources } from './support'

const EVIDENCE_DIR = process.env.RC_ROUND6_EVIDENCE_DIR || ''

const ROLES_CSV = [
  'FUNCTION_KEY;ROLE_BASE;ROLE_TEXT;CHILD_BASE;CHILD_TEXT;PARENT_ROLE;EFFECTIVE_ROLE',
  'FI;ZC:FI:AP_INVOICE:ENK;Accounts Payable Invoice Clerk;ZS:FI:AP1;AP Invoice;ZC:FI:AP_INVOICE:ENK;ZS:FI:AP1',
  'FI;ZC:FI:PAY_RUN:ENS;Payment Run Controller;ZS:FI:PAY1;Payment Run;ZC:FI:PAY_RUN:ENS;ZS:FI:PAY1',
  'MM;ZC:MM:PO_CREATE:ENK;Purchase Order Creator;ZS:MM:PO1;PO Create;ZC:MM:PO_CREATE:ENK;ZS:MM:PO1',
  'MM;ZC:MM:GR_POST:ENK;Goods Receipt Clerk;ZS:MM:GR1;GR Post;ZC:MM:GR_POST:ENK;ZS:MM:GR1',
].join('\n') + '\n'

const ROLE_TCODES_CSV = [
  'EFFECTIVE_ROLE;TCODE;TTEXT',
  'ZS:FI:AP1;FB60;Enter Incoming Invoices',
  'ZS:FI:PAY1;F110;Parameters for Automatic Payment',
  'ZS:MM:PO1;ME21N;Create Purchase Order',
  'ZS:MM:GR1;MIGO;Goods Movement',
].join('\n') + '\n'

const USERS_CSV = [
  'USERNAME;ROLE_NAME;USER_GROUP;FIRST_NAME;LAST_NAME;EMAIL;USER_VALID_FROM;USER_VALID_TO;ROLE_VALID_FROM;ROLE_VALID_TO;USER_LOCKED;USER_TYPE',
  'U_FIN01;ZC:FI:AP_INVOICE:ENK;GRP_FIN;Fina;One;fin1@example.test;20200101;99991231;20200101;99991231;;A',
  'U_FIN01;ZC:FI:PAY_RUN:ENS;GRP_FIN;Fina;One;fin1@example.test;20200101;99991231;20200101;99991231;;A',
  'U_FIN01;ZC:MM:PO_CREATE:ENK;GRP_FIN;Fina;One;fin1@example.test;20200101;99991231;20200101;99991231;;A',
  'U_FIN01;ZC:MM:GR_POST:ENK;GRP_FIN;Fina;One;fin1@example.test;20200101;99991231;20200101;99991231;;A',
  'U_MM01;ZC:MM:PO_CREATE:ENK;GRP_MM;Mina;One;mm1@example.test;20200101;99991231;20200101;99991231;;A',
  'U_MM01;ZC:MM:GR_POST:ENK;GRP_MM;Mina;One;mm1@example.test;20200101;99991231;20200101;99991231;;A',
].join('\n') + '\n'

const SOD_CSV = [
  'RISK;CRITICITY;RISK_TYPE;RISK_TEXT;ACTVT1;ACTVT2;ACTIVITY_SLOT;ACTIVITY;TCODE;TTEXT',
  'R001;High;S;Enter Vendor Invoice and Execute Automatic Payment Run;ACT_AP_INV;ACT_PAY_RUN;ACTVT1;ACT_AP_INV;FB60;Enter Incoming Invoices',
  'R001;High;S;Enter Vendor Invoice and Execute Automatic Payment Run;ACT_AP_INV;ACT_PAY_RUN;ACTVT2;ACT_PAY_RUN;F110;Parameters for Automatic Payment',
  'R002;Medium;S;Create Purchase Order and Post Goods Receipt;ACT_PO_CR;ACT_GR_PS;ACTVT1;ACT_PO_CR;ME21N;Create Purchase Order',
  'R002;Medium;S;Create Purchase Order and Post Goods Receipt;ACT_PO_CR;ACT_GR_PS;ACTVT2;ACT_GR_PS;MIGO;Goods Movement',
].join('\n') + '\n'

async function captureFull(page: Page, name: string) {
  if (!EVIDENCE_DIR) return
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  const original = page.viewportSize() || { width: 1440, height: 900 }
  await page.setViewportSize({ width: original.width, height: 1850 })
  await page.screenshot({ path: path.join(EVIDENCE_DIR, `${name}.png`), fullPage: false })
  await page.setViewportSize(original)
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

async function seedSod(request: APIRequestContext): Promise<SeededSources> {
  const seeded = await seedSources(request, { roles: ROLES_CSV, role_tcodes: ROLE_TCODES_CSV, users: USERS_CSV })
  const sodFile = path.join(seeded.directory, 'sod.csv')
  writeFileSync(sodFile, SOD_CSV)
  const current = (await (await request.get('/api/configuration', { headers })).json()).settings
  const res = await postConfiguration(request, {
    ...current,
    sod_csv_path: sodFile,
    features: { ...current.features, sod: true, user_role_mapping: true },
  })
  expect(res.ok(), await res.text()).toBeTruthy()
  return seeded
}

async function assertUnifiedTwoColumnLayout(page: Page, label: string) {
  const main = page.locator('.sod-overview-main')
  const primary = main.locator('> .sod-overview-primary')
  const side = main.locator('> .sod-overview-side')
  await expect(main).toBeVisible()
  await expect(primary).toBeVisible()
  await expect(side).toBeVisible()

  // No separate bottom 50/50 DashboardGrid remains inside SoD overview
  await expect(page.getByRole('region', { name: 'SoD overview', exact: true }).locator('.dashboard-grid')).toHaveCount(0)

  // Shared column DOM membership
  const riskExposure = primary.getByRole('region', { name: 'Risk Exposure', exact: true })
  const evidence = primary.getByRole('region', { name: 'Evidence freshness and coverage', exact: true })
  const reviews = side.getByRole('region', { name: 'Reviews', exact: true })
  const remediation = side.getByRole('region', { name: 'Remediation', exact: true })
  const period = side.getByRole('region', { name: 'Review period and approval', exact: true })

  for (const loc of [riskExposure, evidence, reviews, remediation, period]) {
    await expect(loc).toBeVisible()
  }

  const [riskBox, evBox, revBox, remBox, perBox] = await Promise.all([
    riskExposure.boundingBox(),
    evidence.boundingBox(),
    reviews.boundingBox(),
    remediation.boundingBox(),
    period.boundingBox(),
  ])
  expect(riskBox && evBox && revBox && remBox && perBox, `${label}: all 5 cards must have bounding boxes`).toBeTruthy()

  // 1. Consistent widths & left alignment within each column
  expect(Math.abs(evBox!.x - riskBox!.x), `${label}: Evidence x matches Risk Exposure x`).toBeLessThanOrEqual(2)
  expect(Math.abs(evBox!.width - riskBox!.width), `${label}: Evidence width matches Risk Exposure width`).toBeLessThanOrEqual(2)
  expect(Math.abs(remBox!.x - revBox!.x), `${label}: Remediation x matches Reviews x`).toBeLessThanOrEqual(2)
  expect(Math.abs(remBox!.width - revBox!.width), `${label}: Remediation width matches Reviews width`).toBeLessThanOrEqual(2)
  expect(Math.abs(perBox!.x - revBox!.x), `${label}: Review period x matches Reviews x`).toBeLessThanOrEqual(2)
  expect(Math.abs(perBox!.width - revBox!.width), `${label}: Review period width matches Reviews width`).toBeLessThanOrEqual(2)

  // 2. Approximate 2:1 column ratio (~2.0 +/- 0.15) and side column strictly to the right of primary column
  expect(revBox!.x, `${label}: right column sits to the right of left column`).toBeGreaterThan(riskBox!.x + riskBox!.width)
  const ratio = riskBox!.width / revBox!.width
  expect(ratio, `${label}: 2:1 column width ratio (got ${ratio.toFixed(2)})`).toBeGreaterThan(1.85)
  expect(ratio, `${label}: 2:1 column width ratio (got ${ratio.toFixed(2)})`).toBeLessThan(2.15)

  // 3. Independent vertical stacking with uniform gap (no unnecessary whitespace, no forced cross-column row alignment)
  const leftGap = evBox!.y - (riskBox!.y + riskBox!.height)
  const rightGap1 = remBox!.y - (revBox!.y + revBox!.height)
  const rightGap2 = perBox!.y - (remBox!.y + remBox!.height)
  expect(leftGap, `${label}: Evidence sits directly below Risk Exposure`).toBeGreaterThanOrEqual(12)
  expect(leftGap, `${label}: no excessive whitespace below Risk Exposure`).toBeLessThanOrEqual(24)
  expect(rightGap1, `${label}: Remediation sits directly below Reviews`).toBeGreaterThanOrEqual(12)
  expect(rightGap1, `${label}: no excessive whitespace below Reviews`).toBeLessThanOrEqual(24)
  expect(rightGap2, `${label}: Review period sits directly below Remediation`).toBeGreaterThanOrEqual(12)
  expect(rightGap2, `${label}: no excessive whitespace below Remediation`).toBeLessThanOrEqual(24)

  // 4. Zero horizontal page overflow
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, `${label}: no horizontal page overflow`).toBeLessThanOrEqual(1)
}

test.describe('AuthLens 2.0.0 R6-02 – SoD Overview Unified 2:1 Grid Layout', () => {
  let seeded: SeededSources | null = null

  test.beforeEach(async ({ request }) => {
    seeded = await seedSod(request)
  })

  test.afterEach(async () => {
    if (seeded) {
      await seeded.cleanup()
      seeded = null
    }
  })

  test('Maintains unified 2:1 independent-stack layout at desktop and laptop widths (filters collapsed and expanded) and collapses cleanly on narrow viewports', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)
    await setTheme(page, 'light')
    await goTo(page, 'SoD')

    // 1. Desktop (1440px), filters collapsed, light & dark
    await assertUnifiedTwoColumnLayout(page, 'Desktop 1440px collapsed light')
    await captureFull(page, 'r6-02-sod-overview-1440-collapsed-light')

    await setTheme(page, 'dark')
    await assertUnifiedTwoColumnLayout(page, 'Desktop 1440px collapsed dark')
    await captureFull(page, 'r6-02-sod-overview-1440-collapsed-dark')
    await setTheme(page, 'light')

    // 2. Desktop (1440px), filters expanded, light & dark
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    await expect(page.getByRole('complementary', { name: 'Filters', exact: true })).toBeVisible()
    await assertUnifiedTwoColumnLayout(page, 'Desktop 1440px expanded light')
    await captureFull(page, 'r6-02-sod-overview-1440-expanded-light')

    await setTheme(page, 'dark')
    await assertUnifiedTwoColumnLayout(page, 'Desktop 1440px expanded dark')
    await captureFull(page, 'r6-02-sod-overview-1440-expanded-dark')
    await setTheme(page, 'light')

    // 3. Laptop (1280px), filters expanded AND collapsed — MUST preserve 2:1 layout (R6-02 breakpoint fix)
    await page.setViewportSize({ width: 1280, height: 800 })
    await assertUnifiedTwoColumnLayout(page, 'Laptop 1280px expanded light')
    await captureFull(page, 'r6-02-sod-overview-1280-expanded-light')

    await page.getByRole('button', { name: 'Hide filters', exact: true }).click()
    await assertUnifiedTwoColumnLayout(page, 'Laptop 1280px collapsed light')

    // 4. Narrow viewport (800px) collapses cleanly into single-column reading order without horizontal overflow
    await page.setViewportSize({ width: 800, height: 900 })
    const riskBox = (await page.getByRole('region', { name: 'Risk Exposure', exact: true }).boundingBox())!
    const evBox = (await page.getByRole('region', { name: 'Evidence freshness and coverage', exact: true }).boundingBox())!
    const revBox = (await page.getByRole('region', { name: 'Reviews', exact: true }).boundingBox())!
    const remBox = (await page.getByRole('region', { name: 'Remediation', exact: true }).boundingBox())!
    const perBox = (await page.getByRole('region', { name: 'Review period and approval', exact: true }).boundingBox())!
    expect(evBox.y).toBeGreaterThan(riskBox.y + riskBox.height)
    expect(revBox.y).toBeGreaterThan(evBox.y + evBox.height)
    expect(remBox.y).toBeGreaterThan(revBox.y + revBox.height)
    expect(perBox.y).toBeGreaterThan(remBox.y + remBox.height)
    expect(Math.abs(riskBox.width - revBox.width)).toBeLessThanOrEqual(2)
    const narrowOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(narrowOverflow).toBeLessThanOrEqual(1)
  })
})
