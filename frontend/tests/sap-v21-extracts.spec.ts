import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { goTo, openSettings, seedSources, sessionUrl, type SeededSources } from './support'

let seeded: SeededSources

const ROLES_CSV = [
  'FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE',
  'MM,ZC:MM:S4_EXAMPLE_ROLE___:,Example composite,ZD:MM:M:S4_EXAMPLE_CHILD:,Example child,ZM:MM:M:S4_EXAMPLE_CHILD:,ZM:MM:M:S4_EXAMPLE_CHILD:',
  'BC,ZC:BC:S4_EXAMPLE_ADMIN__:,Example admin,ZS:BC:D:S4_EXAMPLE_DSP:,Example display,,ZS:BC:D:S4_EXAMPLE_DSP:',
].join('\n') + '\n'

const ROLE_SUFFIXES_CSV = [
  'ROLE_PREFIX,FUNCTION_KEY,ROLE_BASE,ROLE_SUFFIX,ROLE_NAME,PARENT_ROLE,ROLE_TEXT',
  'ZC,MM,ZC:MM:S4_EXAMPLE_ROLE___:,AAA,ZC:MM:S4_EXAMPLE_ROLE___:AAA,,Example composite AAA',
  'ZC,MM,ZC:MM:S4_EXAMPLE_ROLE___:,BBB,ZC:MM:S4_EXAMPLE_ROLE___:BBB,,Example composite BBB',
  'ZC,BC,ZC:BC:S4_EXAMPLE_ADMIN__:,,ZC:BC:S4_EXAMPLE_ADMIN__:,,Exact trailing colon role',
  'ZO,MM,ZO:MM:S4_RELEASE_PO___:,AAA,ZO:MM:S4_RELEASE_PO___:AAA,ZM:MM:S4_RELEASE_PO___:,PO release derived role',
].join('\n') + '\n'

const ROLE_TCODES_CSV = [
  'EFFECTIVE_ROLE,TCODE,TTEXT',
  'ZM:MM:M:S4_EXAMPLE_CHILD:,ME22N,Change Purchase Order',
  'ZM:MM:M:S4_EXAMPLE_CHILD:,ME23N,Display Purchase Order',
  'ZM:MM:S4_RELEASE_PO___:,ME29N,Release Purchase Order',
].join('\n') + '\n'

const USERS_CSV = [
  'USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,EMAIL,USER_VALID_FROM,USER_VALID_TO,ROLE_VALID_FROM,ROLE_VALID_TO,USER_LOCKED,USER_TYPE,USER_LOCK_RAW,COL_FLAG',
  'SYN_V21_ZERO,ZC:MM:S4_EXAMPLE_ROLE___:AAA,GRP_MM,Zero,Lock,zero@example.test,2025-01-01,9999-12-31,,9999-12-31,N,A,0,',
  'SYN_V21_ZERO,ZO:MM:S4_RELEASE_PO___:AAA,GRP_MM,Zero,Lock,zero@example.test,2025-01-01,9999-12-31,2026-01-01,,N,A,0,X',
  'SYN_V21_LOCKED,ZC:BC:S4_EXAMPLE_ADMIN__:,GRP_BC,Locked,Admin,locked@example.test,2025-01-01,9999-12-31,,,Y,A,64,',
].join('\n') + '\n'

const SOD_CSV = [
  'RISK,CRITICITY,RISK_TYPE,RISK_TEXT,ACTVT1,ACTVT2,ACTIVITY_SLOT,ACTIVITY,TCODE,TTEXT',
  'R002,H,S,Maintain order and release it,CC01,CC02,ACTVT1,CC01,ME22N,Change Purchase Order',
  'R002,H,S,Maintain order and release it,CC01,CC02,ACTVT2,CC02,ME29N,NULL',
].join('\n') + '\n'

test.describe('AuthLens 2.1.0 five-extract SAP workflow, USER_LOCK_RAW metadata, and Direct/Inherited origin', () => {
  test.beforeEach(async ({ request }) => {
    seeded = await seedSources(request, {
      roles: ROLES_CSV,
      role_suffixes: ROLE_SUFFIXES_CSV,
      role_tcodes: ROLE_TCODES_CSV,
      users: USERS_CSV,
      sod: SOD_CSV,
    })
  })

  test.afterEach(async () => {
    await seeded.cleanup()
  })

  test('User Details displays Direct/Inherited origin filter, CSV export, and USER_LOCK_RAW secondary metadata (including 0 and 64)', async ({ page }) => {
    await page.goto(sessionUrl)
    await goTo(page, 'Users')
    await page.getByRole('link', { name: 'SYN_V21_ZERO', exact: true }).click()

    const details = page.getByRole('region', { name: 'User details', exact: true })
    await expect(details).toBeVisible()

    // WP-C: USER_LOCK_RAW="0" is preserved and surfaced via secondary InfoTip without altering normalized Unlocked status.
    await expect(details).toContainText('Unlocked')
    const rawLockTip = details.getByRole('button', { name: 'SAP raw lock value' })
    await expect(rawLockTip).toBeVisible()
    await rawLockTip.click()
    const rawLockDialog = page.getByRole('dialog', { name: 'SAP raw lock value' })
    await expect(rawLockDialog).toContainText('USER_LOCK_RAW')
    await expect(rawLockDialog).toContainText('0')
    await page.keyboard.press('Escape')

    // WP-D: Both Direct and Inherited assignments appear under All roles; origin filter narrows table and CSV export.
    await details.getByRole('tab', { name: 'All roles', exact: true }).click()
    const table = details.getByRole('table')
    await expect(table.getByRole('row')).toHaveCount(3) // header + 2 active open-ended assignments
    await expect(table).toContainText('Direct')
    await expect(table).toContainText('Inherited')

    await details.getByLabel('Assignment origin', { exact: true }).selectOption('inherited')
    await expect(table.getByRole('row')).toHaveCount(2) // header + 1 inherited row
    await expect(table).toContainText('ZO:MM:S4_RELEASE_PO___:AAA')
    await expect(table).not.toContainText('ZC:MM:S4_EXAMPLE_ROLE___:AAA')
    await expect(details.getByRole('button', { name: 'Remove assignment origin filter' })).toBeVisible()

    const downloadPromise = page.waitForEvent('download')
    await details.getByRole('button', { name: 'Export CSV', exact: true }).click()
    const download = await downloadPromise
    const csv = readFileSync((await download.path())!, 'utf8')
    expect(csv).toContain('"Assignment origin"')
    expect(csv).toContain('"ZO:MM:S4_RELEASE_PO___:AAA"')
    expect(csv).toContain('"Inherited"')
    expect(csv).not.toContain('"ZC:MM:S4_EXAMPLE_ROLE___:AAA"')

    // Verify USER_LOCK_RAW="64" on locked user
    await goTo(page, 'Users')
    await page.getByRole('link', { name: 'SYN_V21_LOCKED', exact: true }).click()
    await expect(details).toContainText('Locked')
    const lockedTip = details.getByRole('button', { name: 'SAP raw lock value' })
    await expect(lockedTip).toBeVisible()
    await lockedTip.click()
    await expect(page.getByRole('dialog', { name: 'SAP raw lock value' })).toContainText('64')
  })

  test('Settings Data Sources lists all six v2.1.0 sources', async ({ page }) => {
    await openSettings(page, 'Data Sources')
    for (const label of ['Role Catalogue', 'Role Suffixes', 'Role Transactions', 'User Access', 'Employee Directory', 'SoD Matrix']) {
      await expect(page.getByRole('tab', { name: label, exact: true })).toBeVisible()
    }
  })

  test('Health & Diagnostics surfaces coordinated SAP refresh status and 3x2 six-source desktop grid', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openSettings(page, 'Health & Diagnostics')
    const coordCard = page.getByLabel('Coordinated SAP refresh status')
    await expect(coordCard).toBeVisible()
    await expect(coordCard).toContainText('Coordinated SAP refresh')
    await expect(coordCard).toContainText('Extraction-generation consistency')
    await expect(coordCard).toContainText('Employee Directory (AD, independent)')

    const gridCols = await page.locator('.diagnostic-source-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(/\s+/).length)
    expect(gridCols).toBe(3)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
    expect(overflow).toBe(false)
  })
})
