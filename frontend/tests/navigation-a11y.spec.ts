import { test, expect, type Page } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { headers, postConfiguration, goTo, openFilters, closeFilters, expandFilterSection } from './support'
let directory: string
const roles = `FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE
MM,ZC:MM:A,Alpha purchasing,ZS:A1,MM - Purchasing,,ZS:A1
FI,ZC:FI:B,Beta finance,ZS:B,FI - Finance,,ZS:B
`
const roleTcodes = `EFFECTIVE_ROLE,TCODE,TTEXT
ZS:A1,MIGO,Goods movement
ZS:B,FB01,Post document
`
const users = `USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,ROLE_VALID_FROM,ROLE_VALID_TO
DEMO_ONE,ZC:MM:A,G1,Ada,One,20200101,99991231
DEMO_TWO,ZC:FI:B,G2,Bo,Two,20200101,99991231
`
test.beforeEach(async ({ request, context }) => {
  // New tabs do not inherit sessionStorage in the test browser, so give them the same test session.
  await context.addInitScript(() => { try { sessionStorage.setItem('sap-lens-session', 'browser-test-session') } catch { /* optional */ } })
  await request.post('/api/configuration/reset', { headers })
  directory = mkdtempSync(path.join(tmpdir(), 'authlens-nav-'))
  const roleFile = path.join(directory, 'roles.csv'), tcodeFile = path.join(directory, 'role-tcodes.csv'), userFile = path.join(directory, 'users.csv')
  writeFileSync(roleFile, roles); writeFileSync(tcodeFile, roleTcodes); writeFileSync(userFile, users)
  const settings = (await (await request.get('/api/configuration', { headers })).json()).settings
  settings.data_csv_path = roleFile; settings.role_tcode_csv_path = tcodeFile; settings.user_csv_path = userFile
  expect((await postConfiguration(request, settings)).ok()).toBeTruthy()
})
test.afterEach(async ({ request }) => {
  await request.post('/api/configuration/reset', { headers })
  rmSync(directory, { recursive: true, force: true })
})

const main = (page: Page) => page.getByRole('navigation', { name: 'Main navigation', exact: true })
const settings = (page: Page) => page.getByRole('region', { name: 'AuthLens settings', exact: true })
async function openSettings(page: Page) {
  await page.goto('/#session=browser-test-session')
  await page.getByRole('button', { name: 'Open settings', exact: true }).click()
  await expect(settings(page)).toBeVisible()
}
const organization = (page: Page) => settings(page).getByRole('textbox', { name: 'Organization name', exact: true })

test.describe('main navigation from Settings', () => {
  test('destinations are links and navigate immediately when nothing changed', { tag: ['@smoke', '@a11y'] }, async ({ page }) => {
    await openSettings(page)
    // NAV-1: the approved top-level modules (SoD is off in this fixture; Reports offers the account and access reports) with their canonical routes
    await expect(main(page).getByRole('link')).toHaveText(['Dashboard', 'Role Lookup', 'Users', 'Reviews', 'Reports'])
    for (const [name, hash] of [['Role Lookup', '#/role-lookup'], ['Users', '#/users'], ['Reviews', '#/reviews'], ['Dashboard', '#/dashboard']] as const) {
      await expect(main(page).getByRole('link', { name, exact: true })).toHaveAttribute('href', hash)
      await page.getByRole('button', { name: 'Open settings', exact: true }).click()
      await expect(settings(page)).toBeVisible()
      await main(page).getByRole('link', { name, exact: true }).click()
      await expect(settings(page)).toBeHidden()
      await expect(page).toHaveURL(new RegExp(hash.replace('/', '\\/') + '$'))
      await expect(main(page).getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page')
    }
  })

  test('unsaved edits ask first: Cancel keeps the draft, confirming discards it', { tag: '@a11y' }, async ({ page }) => {
    await openSettings(page)
    await organization(page).fill('Draft Organization')
    const prompts: string[] = []
    page.once('dialog', (dialog) => { prompts.push(dialog.message()); void dialog.dismiss() })
    await main(page).getByRole('link', { name: 'Role Lookup', exact: true }).click()
    expect(prompts).toEqual(['Discard unsaved settings changes?'])
    await expect(settings(page)).toBeVisible()
    await expect(organization(page)).toHaveValue('Draft Organization')
    page.once('dialog', (dialog) => { void dialog.accept() })
    await main(page).getByRole('link', { name: 'Role Lookup', exact: true }).click()
    await expect(settings(page)).toBeHidden()
    await expect(page).toHaveURL(/#\/role-lookup$/)
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await expect(organization(page)).not.toHaveValue('Draft Organization')
  })

  test('modified clicks open a new tab and leave the Settings draft untouched; Back and Forward work', { tag: '@a11y' }, async ({ page, context }) => {
    await openSettings(page)
    await organization(page).fill('Draft Organization')
    let dialogs = 0
    page.on('dialog', (dialog) => { dialogs++; void dialog.dismiss() })
    const opened = context.waitForEvent('page')
    await main(page).getByRole('link', { name: 'Users', exact: true }).click({ modifiers: ['Control'] })
    const tab = await opened
    // a new tab starts at about:blank and waitForLoadState() can resolve for it; wait for the address the click opened instead of reading it once
    await expect(tab).toHaveURL(/#\/users$/)
    await tab.close()
    const middle = context.waitForEvent('page')
    await main(page).getByRole('link', { name: 'Reviews', exact: true }).click({ button: 'middle' })
    const second = await middle
    await expect(second).toHaveURL(/#\/reviews$/)
    await second.close()
    expect(dialogs).toBe(0)
    await expect(settings(page)).toBeVisible()
    await expect(organization(page)).toHaveValue('Draft Organization')
  })

  test('Back and Forward move between Settings and the destination', { tag: '@a11y' }, async ({ page }) => {
    await openSettings(page)
    await main(page).getByRole('link', { name: 'Role Lookup', exact: true }).click()
    await expect(page).toHaveURL(/#\/role-lookup$/)
    await page.goBack()
    await expect(settings(page)).toBeVisible()
    await page.goForward()
    await expect(page).toHaveURL(/#\/role-lookup$/)
    await expect(settings(page)).toBeHidden()
  })
})

const accessibleName = (page: Page) => page.evaluate(() => {
  const element = document.activeElement as HTMLElement
  const labelled = element.getAttribute('aria-labelledby')?.split(' ').map((id) => document.getElementById(id)?.textContent).join(' ')
  const label = (element as HTMLInputElement).labels?.[0]?.textContent
  return (element.getAttribute('aria-label') || labelled || label || element.textContent || '').replace(/\s+/g, ' ').trim()
})

test.describe('User Directory keyboard order', () => {
  // Reading order = DOM order: page toolbar, then the filter sidebar (wide) or no sidebar stops (narrow drawer is closed), then the results.
  // The search and exact-username filters lead the sidebar; DOM, visual (top to bottom) and Tab order were verified to agree (TS-1).
  // FLT-01/02/03: the panel's filter discovery and Expand/Collapse all, then each group header followed by its fields; the collapsed Assignments
  // group keeps its fields out of the Tab order. DOM, visual (top to bottom within the scrolling sidebar) and Tab order measured to agree.
  const wide = ['Hide filters', 'Sort users', 'Ascending order, switch to descending', 'Clear filters', 'Close filters', 'Find a filter', 'Expand all filter groups', 'Collapse all filter groups',
    'Saved filters', 'Search 1 active', 'Search users', 'Population', 'Exact usernames', 'SAP user group', 'Organization', 'Functional Group', 'Manager',
    'Access', 'Filter users by role', 'Roles the user must lack', 'Filter users by transaction', 'Exclude users by transaction', 'Assignments']
  // Below 1024 px the search is in the filter drawer; after a search the page reads toolbar, then the active-filter chip (verified, TS-1).
  const narrow = ['Filters', 'Sort users', 'Ascending order, switch to descending', 'Remove user search filter']
  for (const width of [375, 800, 1280, 1600]) test(`Tab and Shift+Tab follow the reading order at ${width}`, { tag: ['@visual', '@a11y'] }, async ({ page }) => {
    const order = width >= 1024 ? wide : narrow
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/#session=browser-test-session')
    await goTo(page, 'Users') // the navigation drawer below 1024 px
    await openFilters(page)
    await page.getByLabel('Search users', { exact: true }).fill('DEMO')
    await expect(page.getByLabel('Search users', { exact: true })).toHaveValue('DEMO')
    await closeFilters(page)
    await page.getByRole('toolbar', { name: 'Page actions' }).getByRole('button').first().focus()
    const forward = [await accessibleName(page)]
    for (let step = 1; step < order.length; step++) { await page.keyboard.press('Tab'); forward.push(await accessibleName(page)) }
    expect(forward).toEqual(order)
    const backward = [await accessibleName(page)]
    for (let step = 1; step < order.length; step++) { await page.keyboard.press('Shift+Tab'); backward.push(await accessibleName(page)) }
    expect(backward).toEqual([...order].reverse())
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  })

  test('the expired checkbox label is clickable and keyboard operable; dropdowns do not move focus into other controls', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/#session=browser-test-session')
    await main(page).getByRole('link', { name: 'Users', exact: true }).click()
    await expandFilterSection(page, 'Assignments') // FLT-02: a secondary group, collapsed by default
    const expired = page.getByRole('checkbox', { name: 'Show expired assignments', exact: true })
    await page.getByText('Show expired assignments', { exact: true }).click()
    await expect(expired).toBeChecked()
    await expired.focus()
    await page.keyboard.press('Space')
    await expect(expired).not.toBeChecked()
    const group = page.getByRole('combobox', { name: 'SAP user group', exact: true })
    await group.focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    await expect(group).toBeFocused()
    await page.keyboard.press('Tab')
    expect(await accessibleName(page)).toBe('Organization') // FLT-02: the next group's header is the next stop in reading order
    await page.keyboard.press('Tab')
    expect(await accessibleName(page)).toBe('Functional Group')
  })
})

test('identifier codeblocks add no keyboard stop: Tab goes from the username link through its open action to its copy button', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/#session=browser-test-session')
  await main(page).getByRole('link', { name: 'Users', exact: true }).click()
  const link = page.getByRole('link', { name: 'DEMO_ONE', exact: true })
  await link.focus()
  await page.keyboard.press('Tab')
  expect(await accessibleName(page)).toBe('Open user details for DEMO_ONE') // the separate open action is the only stop between link and copy
  await page.keyboard.press('Tab')
  expect(await accessibleName(page)).toBe('Copy username DEMO_ONE')
  expect(await page.locator('code[tabindex]:not([tabindex="-1"])').count()).toBe(0)
  await main(page).getByRole('link', { name: 'Role Lookup', exact: true }).click()
  expect(await page.locator('code[tabindex]:not([tabindex="-1"])').count()).toBe(0)
})

test.describe('SAP username deep links', () => {
  test('usernames are links with the user route; a plain click opens the user, modified clicks open a tab', { tag: '@a11y' }, async ({ page, context }) => {
    await page.goto('/#session=browser-test-session')
    await main(page).getByRole('link', { name: 'Users', exact: true }).click()
    const link = page.getByRole('link', { name: 'DEMO_TWO', exact: true })
    await expect(link).toHaveAttribute('href', '#/users/user/DEMO_TWO')
    const opened = context.waitForEvent('page')
    await link.click({ modifiers: ['Control'] })
    const tab = await opened
    await tab.waitForLoadState()
    await expect(tab.getByRole('region', { name: 'User details', exact: true })).toContainText('DEMO_TWO', { timeout: 15000 })
    await tab.close()
    await link.click()
    await expect(page).toHaveURL(/#\/users\/user\/DEMO_TWO$/)
    await expect(page.getByRole('region', { name: 'User details', exact: true })).toContainText('DEMO_TWO')
    await page.goBack()
    await expect(page.getByRole('link', { name: 'DEMO_ONE', exact: true })).toBeVisible()
  })

  test('direct URL loading opens the user; an unknown user is handled gracefully', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/#session=browser-test-session')
    await page.goto('/#/users/user/DEMO_ONE')
    await page.reload()
    await expect(page.getByRole('region', { name: 'User details', exact: true })).toContainText('DEMO_ONE')
    await page.goto('/#/users/user/NO_SUCH_USER')
    await page.reload()
    await expect(page.getByRole('region', { name: 'User details', exact: true })).toBeVisible()
    await expect(page.getByRole('alert').or(page.getByText(/not found|no longer|missing/i)).first()).toBeVisible()
    await page.getByRole('button', { name: /^Back to users/ }).click()
    await expect(page.getByRole('link', { name: 'DEMO_ONE', exact: true })).toBeVisible()
  })
})

test('SoD secondary navigation shows an icon for every view', { tag: '@a11y' }, async ({ page, request }) => {
  const settings = (await (await request.get('/api/configuration', { headers })).json()).settings
  settings.features.sod = true
  await postConfiguration(request, settings)
  await page.goto('/#session=browser-test-session')
  await main(page).getByRole('link', { name: 'SoD', exact: true }).click()
  const links = page.getByRole('navigation', { name: 'SoD views', exact: true }).getByRole('link')
  await expect(links).toHaveText(['Overview', 'Risk Matrix', 'Activity Matrix', 'Access Explorer']) // review pages moved to Reviews (e457ab6)
  for (const link of await links.all()) await expect(link.locator('svg')).toHaveCount(1)
})
