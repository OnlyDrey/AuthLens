import { test, expect } from '@playwright/test'
import { cleanup, openSod, seedGovernance } from './sod-fixture'
import { headers } from './support'

/**
 * RPT-02 regression suite:
 * - Verifies all 7 approved report tiles (2 Review, 2 Access, 3 SoD), Evidence, Saved Templates, and every configuration dialog.
 * - Verifies no-store entry HTML & X-AuthLens-UI-Asset build-identity header alignment.
 * - Verifies explicit non-empty states for API failure (+ Retry), UI version mismatch (+ Reload), incompatible catalog,
 *   unauthorized user, and disabled features (never silently blank).
 */
let directory: string
test.beforeEach(async ({ request }) => { directory = await seedGovernance(request) })
test.afterEach(async ({ request }) => { await cleanup(request, directory) })

test('Reports workspace exposes all 7 catalog tiles, every configuration dialog, and no-store/UI-asset headers', async ({ page, request }) => {
  const rootResp = await request.get('/')
  expect(rootResp.status()).toBe(200)
  expect(rootResp.headers()['cache-control']).toContain('no-store')

  const versionResp = await request.get('/product-version.json')
  expect(versionResp.status()).toBe(200)
  expect(versionResp.headers()['cache-control']).toContain('no-store')
  const versionJson = await versionResp.json()
  expect(typeof versionJson.ui_asset).toBe('string')
  expect(versionJson.ui_asset.length).toBeGreaterThan(0)

  const availResp = await request.get('/api/reports/availability', { headers })
  expect(availResp.status()).toBe(200)
  expect(availResp.headers()['x-authlens-ui-asset']).toBe(versionJson.ui_asset)
  const avail = await availResp.json()
  expect(avail.catalog_version).toBe(2)
  expect(avail.can_export).toBe(true)
  expect(avail.pages).toEqual(['review', 'access', 'sod', 'evidence', 'templates'])

  await openSod(page, 'Reports')
  const views = page.getByRole('navigation', { name: 'Report views', exact: true })
  await expect(views.getByRole('link')).toHaveText([
    'Review Reports',
    'Access Reports',
    'SoD Reports',
    'Evidence',
    'Saved Templates',
  ])

  const expectedByTab: Array<{
    tab: string
    reports: Array<{ name: string; formats: string[] }>
  }> = [
    {
      tab: 'Review Reports',
      reports: [
        { name: 'Formal Access Review', formats: ['PDF', 'DOCX'] },
        { name: 'Access Remediation', formats: ['CSV', 'XLSX', 'PDF', 'DOCX'] },
      ],
    },
    {
      tab: 'Access Reports',
      reports: [
        { name: 'User Access Profile', formats: ['CSV', 'XLSX', 'PDF', 'DOCX'] },
        { name: 'Release Access', formats: ['CSV', 'XLSX'] },
      ],
    },
    {
      tab: 'SoD Reports',
      reports: [
        { name: 'SoD Matrix', formats: ['CSV', 'XLSX'] },
        { name: 'SoD Analysis', formats: ['CSV', 'XLSX'] },
        { name: 'SoD Risk Summary', formats: ['XLSX', 'PDF', 'DOCX'] },
      ],
    },
  ]

  for (const group of expectedByTab) {
    await views.getByRole('link', { name: group.tab, exact: true }).click()
    const list = page.getByRole('list', { name: 'Available reports', exact: true })
    await expect(list.getByRole('listitem')).toHaveCount(group.reports.length)
    for (const item of group.reports) {
      const tile = list.getByRole('listitem', { name: `${item.name} report`, exact: true })
      await expect(tile).toBeVisible()
      await tile.getByRole('button', { name: 'Configure & export', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: item.name, exact: true })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('group', { name: 'Export format', exact: true }).getByRole('button')).toHaveText(item.formats)
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(dialog).toHaveCount(0)
    }
  }

  await views.getByRole('link', { name: 'Evidence', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Review evidence', exact: true })).toBeVisible()

  await views.getByRole('link', { name: 'Saved Templates', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Personal templates', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Shared templates', exact: true })).toBeVisible()
})

test('Reports workspace shows explicit error state with working Retry when availability API fails', async ({ page }) => {
  let failAvailability = true
  await page.route('**/api/reports/availability', async route => {
    if (failAvailability) {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Synthetic catalog backend failure' }),
      })
      return
    }
    await route.continue()
  })

  await page.goto('/#session=browser-test-session')
  await page.goto('/#/reports/review')

  const alertCard = page.getByRole('alert', { name: 'Reports availability error', exact: true })
  await expect(alertCard).toBeVisible()
  await expect(alertCard).toContainText('Reports could not be loaded')
  await expect(alertCard).toContainText('Synthetic catalog backend failure')

  // Retry recovers cleanly to the full catalog
  failAvailability = false
  await alertCard.getByRole('button', { name: 'Retry', exact: true }).click()
  const list = page.getByRole('list', { name: 'Available reports', exact: true })
  await expect(list.getByRole('listitem')).toHaveCount(2)
})

test('Open browser tab immediately flags an in-place Server upgrade via X-AuthLens-UI-Asset mismatch', async ({ page }) => {
  await openSod(page, 'Reports')
  await expect(page.getByRole('list', { name: 'Available reports', exact: true }).getByRole('listitem')).toHaveCount(2)

  // Simulate an in-place Server upgrade returning a newer hashed entry script on the next API response
  await page.route('**/api/reports/availability', async route => {
    const response = await route.fetch()
    const nextHeaders = {
      ...response.headers(),
      'x-authlens-ui-asset': '/assets/index-UPGRADED999.js',
    }
    await route.fulfill({ response, headers: nextHeaders })
  })

  // Trigger a fresh read (as happens on tab return or data revision change after upgrade)
  await page.evaluate(async () => {
    await fetch('/api/reports/availability', { headers: { 'X-SAP-Lens': sessionStorage.getItem('sap-lens-session') || '1' } })
  })
  // Trigger through the SPA client by reloading the configuration query or switching tab
  await page.route('**/api/configuration', async route => {
    const response = await route.fetch()
    const nextHeaders = {
      ...response.headers(),
      'x-authlens-ui-asset': '/assets/index-UPGRADED999.js',
    }
    await route.fulfill({ response, headers: nextHeaders })
  })

  const mismatchBanner = page.locator('[data-ui-version-mismatch="true"]')
  await expect(mismatchBanner).toBeVisible({ timeout: 6000 })
  await expect(mismatchBanner).toContainText('Application update available')
  await expect(mismatchBanner.getByRole('button', { name: 'Reload application', exact: true })).toBeVisible()

  const compatCard = page.getByRole('alert', { name: 'Reports compatibility notice', exact: true })
  await expect(compatCard).toBeVisible()
  await expect(compatCard).toContainText('Application reload required')
})

test('Reports workspace distinguishes incompatible catalog, unauthorized user, and disabled features', async ({ page }) => {
  // 1. Incompatible catalog version -> explicit reload alert (never blank)
  await page.route('**/api/reports/availability', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ catalog_version: 99, pages: ['review'], reports: [], sod_enabled: true }),
    })
  })
  await page.goto('/#session=browser-test-session')
  await page.goto('/#/reports/review')
  const compatCard = page.getByRole('alert', { name: 'Reports compatibility notice', exact: true })
  await expect(compatCard).toBeVisible()
  await expect(compatCard).toContainText('v99')

  // 2. Unauthorized user (can_export: false, empty reports) -> explicit permissions empty state
  await page.unroute('**/api/reports/availability')
  await page.route('**/api/reports/availability', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        catalog_version: 2,
        pages: [],
        reports: [],
        sod_enabled: true,
        can_export: false,
        features: { sod: true, user_role_mapping: true },
        data: { users_loaded: true, directory_loaded: false },
      }),
    })
  })
  await page.reload()
  await page.goto('/#/reports/review')
  await expect(page.getByText('Your account does not have permission to view or export reports.')).toBeVisible()

  // 3. Features disabled -> explicit feature-disabled explanation
  await page.unroute('**/api/reports/availability')
  await page.route('**/api/reports/availability', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        catalog_version: 2,
        pages: [],
        reports: [],
        sod_enabled: false,
        can_export: true,
        features: { sod: false, user_role_mapping: false },
        data: { users_loaded: true, directory_loaded: false },
      }),
    })
  })
  await page.reload()
  await page.goto('/#/reports/review')
  await expect(page.getByText(/SoD is turned off in Settings/)).toBeVisible()
  await expect(page.getByText(/User–Role Mapping is turned off in Settings/)).toBeVisible()
})
