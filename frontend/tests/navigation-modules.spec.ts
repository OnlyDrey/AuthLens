import {inspectTechnicalSources} from './source-details-fixture'
import { test, expect } from '@playwright/test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { headers, postConfiguration, selectSettingsSection } from './support'
// Exercise the actual source-error banner independently of the Dashboard's first-run guidance.
async function sourceWarning(page: import('@playwright/test').Page) {
  await page.route('**/api/configuration', async route => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    await route.fulfill({response, json: {...await response.json(), error: 'Choose a SAP role catalogue or user access CSV in Settings.'}})
  })
}
const sections = ['Organization', 'Appearance & Branding', 'Data & Integrations', 'Access Governance', 'System & Maintenance']
test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/configuration/reset', { headers })).ok()).toBeTruthy()
})

test('data-source actions override every previous section while normal opening resets to default Organization', async ({ page }) => {
  await sourceWarning(page)
  await page.goto('/#session=browser-test-session')
  const sidebar = page.getByRole('tablist', { name: 'Settings sections', exact: true })
  for (const section of sections) {
    await sidebar.getByRole('tab', { name: section, exact: true }).click()
    await expect(sidebar.getByRole('tab', { name: section, exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('button', { name: 'Back to AuthLens', exact: true }).click()
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await expect(sidebar.getByRole('tab', { name: 'Organization', exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('button', { name: 'Back to AuthLens', exact: true }).click()
    await page.getByRole('button', { name: 'Review data source', exact: true }).click()
    await expect(sidebar.getByRole('tab', { name: 'Data & Integrations', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tab', { name: 'Data Sources', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByLabel('Role Catalogue CSV location', { exact: true })).toBeFocused()
    await expect(page.getByLabel('Role Catalogue CSV location', { exact: true })).toBeInViewport()
  }
  await page.reload()
  await selectSettingsSection(page, 'Health & Diagnostics')
  await page.getByRole('tab',{name:'Storage & Logs',exact:true}).click()
  await page.getByText('Source locations and storage details',{exact:true}).click()
  await page.getByRole('tab',{name:'Source Health',exact:true}).click()
  await inspectTechnicalSources(page)
  await page.getByRole('button', { name: 'Back to AuthLens', exact: true }).click()
  await page.getByRole('button', { name: 'Review data source', exact: true }).click()
  await expect(page.getByLabel('Role Catalogue CSV location', { exact: true })).toBeFocused()
})

test('data warning follows the content container at wide and narrow desktop widths', async ({ page }) => {
  await sourceWarning(page)
  await page.goto('/#session=browser-test-session')
  await page.getByRole('button', { name: 'Back to AuthLens', exact: true }).click()
  for (const width of [1920, 1280, 768]) {
    await page.setViewportSize({ width, height: 900 })
    const main = await page.locator('#main-content').evaluate((element) => {
      const rect = element.getBoundingClientRect(), style = getComputedStyle(element)
      return { left: rect.left + parseFloat(style.paddingLeft), right: rect.right - parseFloat(style.paddingRight) }
    })
    const warning = await page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Review data source', exact: true }) }).boundingBox()
    expect(warning!.x).toBeCloseTo(main.left, 0)
    expect(warning!.x + warning!.width).toBeCloseTo(main.right, 0)
  }
})

for (const theme of ['light', 'dark'] as const) {
  test(`navigation has no vertical selection marker and module hues remain varied and readable in ${theme}`, { tag: '@visual' }, async ({ page, request }, testInfo) => {
    expect((await request.post('/api/configuration/theme', { headers, data: { theme } })).ok()).toBeTruthy()
    await page.goto('/#session=browser-test-session')
    const sidebar = page.getByRole('tablist', { name: 'Settings sections', exact: true })
    const tab = sidebar.getByRole('tab', { name: 'Data & Integrations', exact: true })
    await tab.click()
    await expect(tab).toHaveCSS('box-shadow', 'none')
    await expect(tab).toHaveCSS('border-left-width', '0px')
    await tab.press('ArrowDown')
    const next = sidebar.getByRole('tab', { name: 'Access Governance', exact: true })
    await expect(next).toBeFocused()
    await next.press('ArrowUp')
    await expect(tab).toBeFocused()
    await expect(tab).toHaveCSS('outline-style', 'solid')
    await page.getByRole('tab', { name: 'SAP Modules', exact: true }).click()
    const colors = await page.locator('.module-list-row').evaluateAll((rows) => {
      const luminance = (color: string) => {
        const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map((value) => value / 255)
          .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
      }
      return rows.map((row) => {
        const icon = row.querySelector('[data-module-icon]')!, style = getComputedStyle(icon)
        const [high, low] = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a)
        return { id: row.getAttribute('aria-label')!.match(/^Edit (.*?) —/)![1], foreground: style.color, tint: style.backgroundColor, contrast: (high + 0.05) / (low + 0.05) }
      })
    })
    const representatives = colors.filter((item) => ['FI', 'CO', 'MM', 'SD', 'WM', 'EWM', 'PP', 'PM', 'QM', 'BW', 'BTP', 'ABAP'].includes(item.id))
    expect(representatives).toHaveLength(12)
    expect(new Set(representatives.map((item) => item.foreground)).size).toBeGreaterThanOrEqual(10)
    expect(new Set(representatives.map((item) => item.tint)).size).toBe(12)
    for (const item of colors) expect(item.contrast, item.id).toBeGreaterThanOrEqual(3)
    await page.screenshot({ path: testInfo.outputPath(`area-palette-${theme}.png`) })
    await page.reload()
    await selectSettingsSection(page, 'SAP Modules')
    const stable = await page.locator('.module-list-row [data-module-icon]').evaluateAll((icons) => icons.map((icon) => getComputedStyle(icon).backgroundColor))
    expect(stable).toEqual(colors.map((item) => item.tint))
  })
}

test('filter availability is keyboard accessible, persists and preserves explicit color and role data', { tag: '@a11y' }, async ({ page, request }) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'authlens-ui-filter-'))
  const file = path.join(directory, 'role-catalogue.csv')
  const tcodeFile = path.join(directory, 'role-tcodes.csv')
  writeFileSync(file, 'FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE\nFI,Z_UI_FINANCE,Finance role,,, ,Z_UI_FINANCE\nMM,Z_UI_BUYER,Buyer role,,, ,Z_UI_BUYER\nLOCAL_FIN,Z_UI_LOCAL,Local role,,, ,Z_UI_LOCAL\n'.replace(/, ,/g, ',,'))
  writeFileSync(tcodeFile, 'EFFECTIVE_ROLE,TCODE,TTEXT\nZ_UI_FINANCE,FB03,Display doc\nZ_UI_BUYER,ME23N,Display PO\nZ_UI_LOCAL,FB03,Display doc\n')
  try {
    const settings = (await (await request.get('/api/configuration', { headers })).json()).settings
    settings.data_csv_path = file
    settings.role_tcode_csv_path = tcodeFile
    settings.module_overrides.FI = { color: '#123456', enabled: true }
    expect((await postConfiguration(request, settings)).ok()).toBeTruthy()
    const before = await (await request.get('/api/roles', { headers })).json()
    expect(before).toHaveLength(3)
    const sourceColor = (await (await request.get('/api/modules', { headers })).json()).find((item: { function_key: string }) => item.function_key === 'UNCLASSIFIED').color
    await page.goto('/#session=browser-test-session')
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await selectSettingsSection(page, 'SAP Modules')
    await page.getByRole('button', { name: 'Edit FI — Financial Accounting', exact: true }).click()
    const checkbox = page.getByLabel('Show FI in module filters', { exact: true })
    await checkbox.focus()
    await expect(checkbox.locator('..')).toHaveCSS('outline-style', 'solid')
    await checkbox.press('Space')
    await expect(checkbox).not.toBeChecked()
    await page.getByRole('button', { name: 'Apply module changes', exact: true }).click()
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Settings saved successfully.' })).toBeVisible()
    await page.getByRole('button', { name: 'Back to AuthLens', exact: true }).click()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeHidden()
    await expect(page.getByRole('button', { name: /^FI –/ })).toHaveCount(0)
    await page.reload()
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await selectSettingsSection(page, 'SAP Modules')
    await page.getByRole('button', { name: 'Edit FI — Financial Accounting', exact: true }).click()
    await expect(checkbox).not.toBeChecked()
    await expect(page.getByLabel('FI hexadecimal color', { exact: true })).toHaveValue('#123456')
    await page.getByRole('button', { name: 'Reset FI hexadecimal color', exact: true }).click()
    await expect(page.getByLabel('FI hexadecimal color', { exact: true })).toHaveValue('#6f8fc5')
    page.once('dialog', (dialog) => void dialog.accept())
    await page.getByRole('button', { name: 'Cancel module changes', exact: true }).click()
    await page.getByRole('button', { name: 'Back to AuthLens', exact: true }).click()
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await selectSettingsSection(page, 'SAP Modules')
    await page.getByRole('button', { name: 'Edit FI — Financial Accounting', exact: true }).click()
    await expect(page.getByLabel('FI hexadecimal color', { exact: true })).toHaveValue('#123456')
    expect(await (await request.get('/api/roles', { headers })).json()).toEqual(before)
    expect((await (await request.get('/api/modules', { headers })).json()).find((item: { function_key: string }) => item.function_key === 'UNCLASSIFIED').color).toBe(sourceColor)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

for (const theme of ['light', 'dark'] as const) for (const width of [1280, 390]) {
  test(`import source controls and review action are accessible in ${theme} at ${width}px`, { tag: ['@visual', '@a11y'] }, async ({ page, request }, info) => {
    expect((await request.post('/api/configuration/theme', { headers, data: { theme } })).ok()).toBeTruthy()
    await page.setViewportSize({ width, height: 900 })
    await sourceWarning(page)
    await page.goto('/#session=browser-test-session')
    await page.getByRole('button', { name: 'Back to AuthLens', exact: true }).click()
    const action = page.getByRole('button', { name: 'Review data source', exact: true })
    const banner = page.getByRole('alert').filter({ has: action })
    await expect(banner).toContainText('Choose a SAP role catalogue or user access CSV in Settings.')
    await expect(action).toHaveCSS('text-decoration-line', 'none')
    await expect(action).toHaveCSS('border-top-width', '1px')
    await expect(action.locator('svg.lucide-database')).toHaveAttribute('aria-hidden', 'true')
    const normal = await action.evaluate(element => getComputedStyle(element).backgroundColor)
    await action.hover()
    expect(await action.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(normal)
    await action.focus()
    await action.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(action).toBeFocused()
    await expect(action).toHaveCSS('outline-style', 'solid')
    const bounds = await banner.boundingBox(), button = await action.boundingBox()
    expect(button!.x).toBeGreaterThanOrEqual(bounds!.x)
    expect(button!.x + button!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width)
    expect(await banner.evaluate(element => element.scrollWidth <= element.clientWidth)).toBeTruthy()
    await page.screenshot({ path: info.outputPath('review-button.png'), fullPage: true })
    await action.press('Enter')
    if(width<768)await expect(page.getByRole('button',{name:/^Settings sections:/})).toHaveAccessibleName('Settings sections: Data & Integrations')
    else await expect(page.getByRole('tab', { name: 'Data & Integrations', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tab', { name: 'Data Sources', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByLabel('Role Catalogue CSV location', { exact: true })).toBeFocused()
    const catalogue = page.getByRole('tab', { name: 'Role Catalogue', exact: true })
    const users = page.getByRole('tab', { name: 'User Access', exact: true })
    await expect(catalogue.locator('svg.lucide-library-big')).toHaveAttribute('aria-hidden', 'true')
    await expect(users.locator('svg.lucide-users-round')).toHaveAttribute('aria-hidden', 'true')
    for (const tab of [catalogue, users]) {
      await expect(tab).toHaveCSS('border-top-width', '0px')
      await expect(tab).toHaveCSS('border-left-width', '0px')
      await expect(tab).toHaveCSS('box-shadow', 'none')
      const alignment = await tab.evaluate(element => {
        const icon = element.querySelector('svg')!.getBoundingClientRect()
        const label = element.querySelector('span')!.getBoundingClientRect()
        return Math.abs(icon.y + icon.height / 2 - label.y - label.height / 2)
      })
      expect(alignment).toBeLessThanOrEqual(1)
    }
    const selected=await catalogue.evaluate(element=>getComputedStyle(element).borderBottomColor)
    await expect(catalogue).toHaveCSS('border-bottom-width','2px')
    await expect(users).toHaveCSS('border-bottom-width','2px')
    await expect(catalogue).toHaveCSS('text-decoration-line','none')
    await expect(users).toHaveCSS('text-decoration-line','none')
    const suffixes = page.getByRole('tab', { name: 'Role Suffixes', exact: true })
    await catalogue.focus()
    await catalogue.press('ArrowRight')
    await expect(suffixes).toBeFocused()
    await expect(suffixes).toHaveAttribute('aria-selected', 'true')
    await expect(suffixes).toHaveCSS('outline-style', 'solid')
    await expect(suffixes).toHaveCSS('border-top-width', '0px')
    await expect(suffixes).toHaveCSS('border-bottom-color', selected)
    await expect(suffixes).toHaveCSS('border-bottom-width','2px')
    await expect(suffixes).toHaveCSS('text-decoration-line','none')
    await expect(page.getByRole('tabpanel', { name: 'Role Suffixes', exact: true })).toBeVisible()
    await suffixes.press('Home')
    await expect(catalogue).toBeFocused()
    await expect(catalogue).toHaveAttribute('aria-selected', 'true')
    const selector = page.getByRole('tablist', { name: 'Import source', exact: true })
    expect(await selector.evaluate(element => element.scrollWidth <= element.clientWidth)).toBeTruthy()
    await page.screenshot({ path: info.outputPath('import-selector.png'), fullPage: true })
  })
}
