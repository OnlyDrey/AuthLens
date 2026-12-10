import { selectSettingsSection } from './support'
import { test, expect, type Page } from '@playwright/test'

// RC-UX-09: Consolidated Settings sidebar — 3 category headings, primary destinations + About AuthLens footer.
// Without a sign-in server (this fixture) Users & Security is not listed; with one, administrators see it.
// Component Library is removed from the ordinary sidebar and reachable directly at #/settings/component-library.
const groups: [string, string[]][] = [
  ['General', ['Organization', 'Appearance & Branding']],
  ['Data & Governance', ['Data & Integrations', 'Access Governance']],
  ['System', ['System & Maintenance']],
]
const order = [...groups.flatMap(([, tabs]) => tabs), 'About AuthLens']

const open = async (page: Page, width = 1280, height = 900) => {
  await page.setViewportSize({ width, height })
  await page.goto('/#session=browser-test-session')
  await page.getByRole('button', { name: 'Open settings', exact: true }).click()
  if (width < 768) await expect(page.getByRole('button', { name: /^Settings sections:/ })).toBeVisible()
  else await expect(page.getByRole('tablist', { name: 'Settings sections' })).toBeVisible()
}

test('settings navigation is consolidated into 3 groups, ordered, omits Component Library from sidebar, and every section opens with its heading @workflow', async ({ page }) => {
  await open(page)
  const nav = page.getByRole('tablist', { name: 'Settings sections' })
  await expect(nav.getByRole('tab')).toHaveText(order)
  await expect(nav.locator('.settings-nav-category')).toHaveText(groups.map(([label]) => label))
  for (const [label, tabs] of groups) await expect(nav.locator('.settings-nav-group').filter({ hasText: label }).getByRole('tab')).toHaveText(tabs)
  await expect(nav.locator('.settings-nav-footer').getByRole('tab')).toHaveText(['About AuthLens'])
  await expect(nav.getByRole('tab', { name: 'Users & Security', exact: true })).toHaveCount(0)
  await expect(nav.getByRole('tab', { name: 'User Management', exact: true })).toHaveCount(0)
  await expect(nav.getByRole('tab', { name: 'Component Library', exact: true })).toHaveCount(0)
  // Back to AuthLens stays first, outside the tab list.
  const back = page.getByRole('button', { name: 'Back to AuthLens', exact: true })
  expect((await back.boundingBox())!.y).toBeLessThan((await nav.boundingBox())!.y)
  for (const name of order) {
    await nav.getByRole('tab', { name, exact: true }).click()
    await expect(nav.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#settings-heading')).toHaveText(name)
    await expect(nav.locator('[aria-selected="true"]')).toHaveCount(1)
  }
})

test('arrow keys follow the visual order and wrap through the About footer @component', async ({ page }) => {
  await open(page)
  const nav = page.getByRole('tablist', { name: 'Settings sections' })
  await nav.getByRole('tab', { name: order[0], exact: true }).focus()
  for (const name of order.slice(1)) {
    await page.keyboard.press('ArrowDown')
    await expect(nav.getByRole('tab', { name, exact: true })).toBeFocused()
    await expect(nav.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true')
  }
  await page.keyboard.press('ArrowDown')
  await expect(nav.getByRole('tab', { name: order[0], exact: true })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(nav.getByRole('tab', { name: 'About AuthLens', exact: true })).toBeFocused()
  await page.keyboard.press('Home')
  await expect(nav.getByRole('tab', { name: order[0], exact: true })).toBeFocused()
  await page.keyboard.press('End')
  await expect(nav.getByRole('tab', { name: 'About AuthLens', exact: true })).toBeFocused()
  // Only the focused tab is in the Tab sequence.
  await expect(nav.locator('[role="tab"][tabindex="0"]')).toHaveCount(1)
})

for (const [width, height] of [[1280, 900], [1280, 520], [800, 600], [375, 700]]) {
  test(`About stays at the bottom and only the groups scroll at ${width}x${height} @visual`, async ({ page }) => {
    await open(page, width, height)
    if (width < 768) {
      await expect(page.locator('.settings-sidebar')).toBeHidden()
      await selectSettingsSection(page, 'About AuthLens')
      await expect(page.locator('#settings-heading')).toHaveText('About AuthLens')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      return
    }
    const sidebar = page.locator('.settings-sidebar')
    const scroll = page.locator('.settings-nav-scroll')
    const about = page.getByRole('tab', { name: 'About AuthLens', exact: true })
    const side = (await sidebar.boundingBox())!, aboutBox = (await about.boundingBox())!, scrollBox = (await scroll.boundingBox())!
    // The footer sits at the bottom of the sidebar, below the scroll area, inside the viewport.
    expect(aboutBox.y + aboutBox.height).toBeLessThanOrEqual(side.y + side.height + 1)
    expect(aboutBox.y + aboutBox.height).toBeLessThanOrEqual(height)
    expect(aboutBox.y).toBeGreaterThanOrEqual(scrollBox.y + scrollBox.height - 1)
    // The sidebar itself never scrolls; the group list may.
    expect(await sidebar.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
    // The last group tab can be scrolled into view without overlapping the footer.
    const last = page.getByRole('tab', { name: 'System & Maintenance', exact: true })
    await last.scrollIntoViewIfNeeded()
    const lastBox = (await last.boundingBox())!
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(aboutBox.y)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (width <= 700) await expect(page.locator('.settings-nav-category').first()).toBeHidden()
  })
}
