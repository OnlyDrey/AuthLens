import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { goTo, headers, mainNavigation, seedSources, type SeededSources } from './support'

/** RPT-01 / NAV-4: the Reports module. Availability comes from the backend per report; SoD off still offers Access Reports and Saved Templates. */
const roles = `FUNCTION_KEY,AGR_NAME,TEXT,CHILD_AGR,CHILD_AGR_TEXT,TCODE,TTEXT
MM,ZC:MM:BUY:ENP,Buyer plant,ZS:SH,MM - Shared purchasing,MIGO,Goods movement
`
const users = `USERNAME,ROLE_NAME,USER_GROUP,ROLE_VALID_FROM,ROLE_VALID_TO
SYN_REP_A,ZC:MM:BUY:ENP,G1,20200101,99991231
SYN_REP_B,ZC:MM:BUY:ENP,G2,20200101,99991231
`
let seeded: SeededSources
test.beforeEach(async ({ request }) => { seeded = await seedSources(request, { roles, users }) })
test.afterEach(async () => { await seeded.cleanup() })

test('Reports opens its first available page and generates configurable reports with preview', { tag: '@workflow' }, async ({ page, request }) => {
  const availability = await (await request.get('/api/reports/availability', { headers })).json()
  expect(availability.sod_enabled).toBe(false)
  expect(availability.pages).toEqual(['access', 'templates'])
  await page.goto('/#session=browser-test-session')
  await expect(mainNavigation(page).getByRole('link')).toHaveText(['Dashboard', 'Role Lookup', 'Users', 'Reviews', 'Reports'])
  await mainNavigation(page).getByRole('link', { name: 'Reports', exact: true }).click()
  await expect(page).toHaveURL(/#\/reports\/access$/) // First available tab when SoD is turned off
  const views = page.getByRole('navigation', { name: 'Report views', exact: true })
  await expect(views.getByRole('link')).toHaveText(['Access Reports', 'Saved Templates'])
  // Catalog tiles on Access Reports: User Access Profile and Release Access only
  const tiles = page.getByRole('list', { name: 'Available reports', exact: true }).getByRole('listitem')
  await expect(tiles).toHaveCount(2)
  // Open User Access Profile configuration dialog: switch to Role assignments, check required username, preview and export CSV + XLSX
  const profileTile = page.getByRole('listitem', { name: 'User Access Profile report', exact: true })
  await profileTile.getByRole('button', { name: 'Configure & export', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'User Access Profile', exact: true })
  await dialog.getByLabel('Report dataset', { exact: true }).selectOption('role_assignments')
  await expect(dialog.getByRole('checkbox', { name: 'SAP username (required)', exact: true })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: 'SAP user group', exact: true }).uncheck()
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
  const preview = dialog.getByRole('region', { name: 'Report preview', exact: true })
  await expect(preview).toContainText('2 rows')
  await expect(preview.getByRole('table').getByRole('columnheader').first()).toHaveText('SAP username')
  await expect(preview.getByRole('table').getByRole('columnheader', { name: 'SAP user group', exact: true })).toHaveCount(0)
  const csvDownload = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export CSV', exact: true }).click()
  expect((await csvDownload).suggestedFilename()).toMatch(/^authlens-user-access-profile-\d{4}-\d{2}-\d{2}\.csv$/)
  await dialog.getByRole('group', { name: 'Export format', exact: true }).getByRole('button', { name: 'XLSX', exact: true }).click()
  const xlsxDownload = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export XLSX', exact: true }).click()
  expect((await xlsxDownload).suggestedFilename()).toMatch(/^authlens-user-access-profile-\d{4}-\d{2}-\d{2}\.xlsx$/)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  // A page the account may not use resolves to an available one.
  await page.goto('/#/reports/sod')
  await expect(page).toHaveURL(/#\/reports\/access$/)
})

// #35: User Access Profile offers the same export scope as the User Directory; preview and file agree.
test('User Access Profile report exports matching role assignments or all assignments of the matching users', { tag: '@workflow' }, async ({ page, request }) => {
  await seeded.cleanup()
  seeded = await seedSources(request, { roles: `${roles}FI,ZC:FI:B,Beta,ZS:B,FI - Accounting,FB03,Display document\n`, users: `${users}SYN_REP_A,ZC:FI:B,G1,20200101,99991231\nSYN_REP_C,ZC:FI:B,G1,20200101,99991231\n` })
  await page.goto('/#session=browser-test-session')
  await goTo(page, 'Access Reports')
  await page.getByRole('listitem', { name: 'User Access Profile report', exact: true }).getByRole('button', { name: 'Configure & export', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'User Access Profile', exact: true })
  await dialog.getByLabel('Report dataset', { exact: true }).selectOption('role_assignments')
  await dialog.getByRole('textbox', { name: 'Role name', exact: true }).fill('ZC:MM:BUY:ENP')
  const scope = dialog.getByLabel('Assignment rows', { exact: true })
  await expect(scope).toHaveValue('matching')
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(dialog.getByRole('region', { name: 'Report preview', exact: true })).toContainText('2 rows') // SYN_REP_A and SYN_REP_B, the role only
  await scope.selectOption('all_assignments')
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(dialog.getByRole('region', { name: 'Report preview', exact: true })).toContainText('3 rows') // plus SYN_REP_A's other role; SYN_REP_C is outside the population
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export CSV', exact: true }).click()
  const file = await download
  const lines = readFileSync((await file.path())!, 'utf8').replace(new RegExp(`^${String.fromCharCode(0xfeff)}`), '').trim().split(/\r?\n/).slice(1)
  expect(lines).toHaveLength(3)
  expect(lines.some(line => line.includes('SYN_REP_C'))).toBe(false)
  expect(lines.filter(line => line.includes('ZC:FI:B'))).toHaveLength(1)
})

test('legacy report routes resolve to the first available page and Goto opens Access Reports', async ({ page }) => {
  await page.goto('/#session=browser-test-session')
  await goTo(page, 'Access Reports')
  await expect(page).toHaveURL(/#\/reports\/access$/)
  await page.goto('/#/reviews/reports')
  await expect(page).toHaveURL(/#\/reports\/access$/)
  await page.goto('/#/reports')
  await expect(page).toHaveURL(/#\/reports\/access$/)
})
