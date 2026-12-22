import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cleanup, createPeriod, names, openSod, seedGovernance } from './sod-fixture'
import { goTo, pickMulti } from './support'

let directory = ''
test.beforeEach(async ({ request }) => { directory = await seedGovernance(request, 'static') })
test.afterEach(async ({ request }) => { await cleanup(request, directory) })

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Filters', exact: true })
const SOD_VIEWS = ['Overview', 'Risk Matrix', 'Activity Matrix', 'Access Explorer']
/** An SoD view through the SoD view navigation (entering SoD through the main navigation when on a Reviews page), a Reviews page through
 *  Reviews (NAV-3). SoD and Reviews are one review workspace: shared selections and the review context travel between them. */
const goto = async (page: Page, link: string) => {
  if (!SOD_VIEWS.includes(link)) return goTo(page, link)
  const views = page.getByRole('navigation', { name: 'SoD views', exact: true })
  if (!(await views.isVisible())) await goTo(page, 'SoD')
  await views.getByRole('link', { name: link, exact: true }).click()
}
const selected = (page: Page, label: string) => sidebar(page).getByRole('group', { name: `Selected ${label}` })
const rows = (page: Page) => page.locator('tbody th.matrix-row-head code')
const clearPage = (page: Page) => sidebar(page).getByRole('button', { name: 'Clear page filters', exact: true })
const clearAll = (page: Page) => sidebar(page).getByRole('button', { name: 'Clear all SoD filters', exact: true })
const roleConflicts = async (page: Page) => { await goto(page, 'Access Explorer'); await page.getByRole('tab', { name: 'Role conflicts', exact: true }).click() }

test('RC-BUG-22: page/tab navigation resets transient SoD filters instead of leaking selections across views', async ({ page }) => {
  await openSod(page, 'Risk Matrix')
  await pickMulti(sidebar(page), 'SAP user group', 'FIN', page)
  await pickMulti(sidebar(page), 'SAP user group', 'P2P', page)
  await pickMulti(sidebar(page), 'Risk ID', 'R1', page)
  await expect(rows(page)).toHaveCount(2) // FIN and P2P users with R1
  for (const link of ['Activity Matrix', 'Access Explorer', 'Work Queue']) {
    await goto(page, link)
    await expect(selected(page, 'SAP user group')).toHaveCount(0)
    await expect(selected(page, 'Risk ID')).toHaveCount(0)
  }
  await goto(page, 'Overview')
  await goto(page, 'Risk Matrix')
  await expect(selected(page, 'SAP user group')).toHaveCount(0)
  await pickMulti(sidebar(page), 'SAP user group', 'FIN', page)
  await pickMulti(sidebar(page), 'SAP user group', 'P2P', page)
  await page.getByRole('button', { name: 'Remove SAP user group FIN', exact: true }).click()
  await expect(selected(page, 'SAP user group')).not.toContainText('FIN')
  await expect(selected(page, 'SAP user group')).toContainText('P2P')
})

test('a page that does not offer a filter renders no stale chips and returning to Risk Matrix opens fresh (RC-BUG-22)', async ({ page }) => {
  await openSod(page, 'Risk Matrix')
  await pickMulti(sidebar(page), 'SAP username', names.a, page)
  await expect(rows(page)).toHaveCount(1)
  await roleConflicts(page)
  await expect(page.getByRole('combobox', { name: 'SAP username', exact: true })).toHaveCount(0) // the page has no such filter ...
  await expect(page.getByRole('button', { name: new RegExp(`Remove SAP username`) })).toHaveCount(0) // ... and shows no chip for it
  await expect(page.getByRole('heading', { name: /potential role/i }).or(page.getByText(/potential (role|combination)/i)).first()).toBeVisible()
  await goto(page, 'Risk Matrix')
  await expect(selected(page, 'SAP username')).toHaveCount(0)
  await expect(rows(page)).toHaveCount(2)
})

test('local page filters stay independent and reset on forward destination changes (RC-BUG-22)', async ({ page }) => {
  await openSod(page, 'Risk Matrix')
  await pickMulti(sidebar(page), 'SAP user group', 'FIN', page)
  await page.getByRole('button', { name: /^Pending risks/ }).click() // a status tile is local to this matrix
  await expect(page.getByRole('button', { name: /^Pending risks/ })).toHaveAttribute('aria-pressed', 'true')
  await goto(page, 'Activity Matrix')
  await expect(selected(page, 'SAP user group')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Pending activities/ })).toHaveAttribute('aria-pressed', 'false')
  await goto(page, 'Risk Matrix')
  await expect(page.getByRole('button', { name: /^Pending risks/ })).toHaveAttribute('aria-pressed', 'false')
})

test('Clear page filters and Clear all SoD filters reset active selections on the current page', async ({ page }) => {
  await openSod(page, 'Risk Matrix')
  await pickMulti(sidebar(page), 'SAP user group', 'FIN', page)
  await pickMulti(sidebar(page), 'Risk ID', 'R2', page)
  await page.getByRole('button', { name: /^Pending risks/ }).click()
  await expect(selected(page, 'SAP user group')).toContainText('FIN')
  await expect(selected(page, 'Risk ID')).toContainText('R2')
  await clearPage(page).click()
  await expect(selected(page, 'SAP user group')).toHaveCount(0)
  await expect(selected(page, 'Risk ID')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Pending risks/ })).toHaveAttribute('aria-pressed', 'false')
  await pickMulti(sidebar(page), 'SAP user group', 'FIN', page)
  await expect(clearAll(page)).toBeEnabled()
  await clearAll(page).click()
  await expect(selected(page, 'SAP user group')).toHaveCount(0)
  await expect(rows(page)).toHaveCount(2)
  await expect(clearAll(page)).toBeDisabled() // nothing left to clear
})

test('Saved Filters persist across visits and load cleanly without leaking across pages (RC-BUG-22)', async ({ page }) => {
  await openSod(page, 'Risk Matrix')
  await pickMulti(sidebar(page), 'SAP user group', 'P2P', page)
  await page.locator('div.saved-filter-toolbar[aria-label="sod_risk_matrix saved filters"]').getByRole('button', { name: /Saved filters/ }).click()
  const menu = page.getByRole('dialog', { name: 'sod_risk_matrix saved filters', exact: true })
  await menu.getByLabel('Saved filter name', { exact: true }).fill('Shared P2P')
  await menu.getByRole('button', { name: 'Save as new', exact: true }).click()
  await expect(menu).toContainText('Saved filters updated.')
  await page.keyboard.press('Escape')
  await clearAll(page).click()
  await expect(selected(page, 'SAP user group')).toHaveCount(0)
  await page.locator('div.saved-filter-toolbar[aria-label="sod_risk_matrix saved filters"]').getByRole('button', { name: /Saved filters/ }).click()
  const box = menu.getByRole('combobox', { name: 'Saved filter', exact: true })
  await box.click(); await box.fill('Shared')
  await page.getByRole('option').filter({ hasText: 'Shared P2P' }).first().click()
  await menu.getByRole('button', { name: 'Load', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(selected(page, 'SAP user group')).toContainText('P2P')
  await goto(page, 'Access Explorer')
  await expect(selected(page, 'SAP user group')).toHaveCount(0) // RC-BUG-22: navigating to another page starts clean
})

test('the review context stays selected across SoD pages while transient filters reset on page change (RC-BUG-22)', async ({ page, request }) => {
  const id = await createPeriod(request, 'Shared filter period')
  await openSod(page, 'Risk Matrix')
  await page.reload()
  await page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('link', { name: 'SoD', exact: true }).click()
  await goto(page, 'Risk Matrix')
  const context = page.getByRole('combobox', { name: 'Review context', exact: true })
  await context.selectOption(id)
  await pickMulti(sidebar(page), 'SAP user group', 'FIN', page)
  for (const link of ['Activity Matrix', 'Access Explorer', 'Work Queue', 'Overview']) {
    await goto(page, link)
    await expect(context).toHaveValue(id)
  }
  await goto(page, 'Risk Matrix')
  await expect(context).toHaveValue(id)
  await expect(selected(page, 'SAP user group')).toHaveCount(0)
  await pickMulti(sidebar(page), 'SAP user group', 'FIN', page)
  await context.selectOption('current')
  await expect(selected(page, 'SAP user group')).toContainText('FIN') // switching context on the same page keeps the scope filters ...
  await goto(page, 'Review Periods')
  await expect(page.getByRole('complementary', { name: 'Filters', exact: true })).toHaveCount(0) // ... and Review Periods has no investigation filters
})

test('exports follow the active filters on the current page', async ({ page }) => {
  await openSod(page, 'Access Explorer')
  await pickMulti(sidebar(page), 'SAP user group', 'P2P', page)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /Export CSV/ }).first().click()
  const text = readFileSync((await (await download).path())!, 'utf8')
  expect(text).toContain(names.b)
  expect(text).not.toContain(names.a)
})

test('browser back and forward restore the filters of each step', async ({ page }) => {
  await openSod(page, 'Risk Matrix')
  await pickMulti(sidebar(page), 'SAP user group', 'FIN', page)
  await goto(page, 'Activity Matrix')
  await expect(selected(page, 'SAP user group')).toHaveCount(0) // RC-BUG-22: fresh on forward transition
  await pickMulti(sidebar(page), 'SAP user group', 'P2P', page)
  await expect(selected(page, 'SAP user group')).toContainText('P2P')
  await page.goBack()
  await expect(selected(page, 'SAP user group')).toHaveCount(0) // Activity Matrix before P2P was picked
  await page.goBack()
  await expect(page).toHaveURL(/#\/sod\/risk-matrix/)
  await expect(selected(page, 'SAP user group')).toContainText('FIN')
  await page.goForward()
  await page.goForward()
  await expect(selected(page, 'SAP user group')).toContainText('P2P')
})
