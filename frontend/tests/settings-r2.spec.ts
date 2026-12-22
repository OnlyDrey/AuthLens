import { test, expect, type Page } from '@playwright/test'
import { selectSettingsSection } from './support'

const openHealth = async (page: Page, width = 1280) => {
  await page.setViewportSize({ width, height: 1000 })
  await page.goto('/#session=browser-test-session')
  await page.getByRole('button', { name: 'Open settings', exact: true }).click()
  await selectSettingsSection(page, 'Health & Diagnostics')
  await expect(page.getByRole('region', { name: 'Data source health', exact: true })).toBeVisible()
}

test('Data Source Health cards sit in a 3x2 grid without stretching adjacent cards when expanded', async ({ page }) => {
  await openHealth(page)
  const region = page.getByRole('region', { name: 'Data source health', exact: true })
  const cards = region.locator('section.source-health-card')
  const count = await cards.count()
  expect(count).toBe(6)
  const boxes = async () => Promise.all(Array.from({ length: count }, async (_, index) => (await cards.nth(index).boundingBox())!))
  const before = await boxes()
  expect(new Set(before.map(box => Math.round(box.x))).size).toBe(3)
  const first = cards.first()
  await first.getByRole('button', { name: 'Technical details' }).click()
  await expect(first.getByRole('button', { name: 'Technical details' })).toHaveAttribute('aria-expanded', 'true')
  const after = await boxes(), grown = after[0].height - before[0].height
  expect(grown).toBeGreaterThan(20)
  for (let index = 1; index < count; index++) {
    expect(Math.round(after[index].height)).toBe(Math.round(before[index].height)) // sibling cards never stretch
  }
  await first.getByRole('button', { name: 'Technical details' }).click()
  expect(Math.round((await first.boundingBox())!.height)).toBe(Math.round(before[0].height))
})

test('each source card has Technical details and Review source side by side with icons; locations live in the expanded section', async ({ page }) => {
  await openHealth(page)
  const first = page.getByRole('region', { name: 'Data source health', exact: true }).locator('section.source-health-card').first()
  const details = first.getByRole('button', { name: 'Technical details' }), review = first.getByRole('button', { name: 'Review source' })
  const [a, b] = [await details.boundingBox(), await review.boundingBox()]
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(4); expect(b!.x).toBeGreaterThan(a!.x + a!.width - 1)
  await expect(details.locator('svg')).toHaveCount(1); await expect(review.locator('svg')).toHaveCount(1)
  await expect(first.getByRole('button', { name: 'Locations and diagnostics' })).toHaveCount(0)
  await details.click()
  await expect(first.getByRole('button', { name: 'Locations and diagnostics' })).toBeVisible()
})

test('Component Library: tab strip has room above and its scrollbar never overlaps the underline, and the new patterns are shown', async ({ page }) => {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/#session=browser-test-session')
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await selectSettingsSection(page, 'Component Library')
    const strip = page.getByRole('tablist', { name: 'Component categories' })
    const tab = strip.getByRole('tab', { name: 'All components', exact: true })
    const [stripBox, tabBox, intro] = [await strip.boundingBox(), await tab.boundingBox(), await page.getByLabel('Component Library previews').locator('> p').first().boundingBox()]
    expect(stripBox!.y - (intro!.y + intro!.height)).toBeGreaterThanOrEqual(8) // room above the tabs
    const clientHeight = await strip.evaluate(el => el.clientHeight)
    expect(tabBox!.y + tabBox!.height - stripBox!.y).toBeLessThanOrEqual(clientHeight + 0.5) // the underline is inside the client area, above any scrollbar
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy()
  }
  await page.setViewportSize({ width: 1280, height: 1000 })
  const patterns = page.getByRole('region', { name: 'Summaries and data presentation' })
  await patterns.scrollIntoViewIfNeeded()
  for (const name of ['Compact KPI', 'Information list', 'Chart presentation', 'Table states', 'Codeblock', 'Validation status', 'Disclosure and expandable cards', 'Multiselect toolbar', 'Heatmap controls', 'Modal layout']) await expect(patterns.getByRole('region', { name, exact: true })).toBeVisible()
  await patterns.getByRole('button', { name: 'Open wide modal' }).click()
  const dialog = page.getByRole('dialog', { name: 'Demo evidence modal' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})
