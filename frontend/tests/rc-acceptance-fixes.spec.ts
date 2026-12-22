import { test, expect, type Page } from '@playwright/test'
import { cleanup, names, seedGovernance } from './sod-fixture'
import { goTo, headers, postConfiguration, seedSources } from './support'

const ADMIN = {
  id: 'admin-1',
  username: 'admin',
  display_name: 'Administrator',
  role: 'administrator',
  permissions: ['read', 'export', 'profile', 'review', 'approve', 'admin', 'accounts'],
  enabled: true,
  revision: 1,
  last_login: 1795200000,
  theme: null,
}

async function mockAuthAdmin(page: Page) {
  await page.route('**/api/auth/state', route => route.fulfill({ json: { provider: 'local-sessions', setup_required: false } }))
  await page.route('**/api/auth/me', route => route.fulfill({ json: ADMIN }))
  await page.route('**/api/auth/users', route => route.fulfill({ json: { items: [ADMIN] } }))
  await page.route('**/api/auth/migration', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/auth/session', route =>
    route.fulfill({
      json: {
        now: 1_000_000,
        idle_enabled: true,
        idle_seconds: 1800,
        absolute_seconds: 43200,
        warning_seconds: 300,
        idle_expires_at: 1_001_800,
        absolute_expires_at: 1_043_200,
        expires_at: 1_001_800,
        reason: 'inactivity',
      },
    }),
  )
  await page.route('**/api/auth/audit', route =>
    route.fulfill({
      json: {
        items: [
          {
            id: 'evt-1',
            at: 1795200000,
            actor: 'admin',
            operation: 'session.login',
            target: 'admin',
          },
          {
            id: 'evt-2',
            at: 1795203600,
            actor: 'admin',
            operation: 'policy.session_inactivity_update',
            target: 'session_inactivity',
          },
        ],
      },
    }),
  )
}

test('RC-BUG-01: global connection banner aligns full-width inside main container on Dashboard and Settings', async ({ page, request }) => {
  const directory = await seedGovernance(request)
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#session=browser-test-session')
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()

    // Trigger connection loss
    await page.route('**/api/**', route => route.abort('connectionrefused'))
    await page.getByRole('button', { name: 'Refresh role data from CSV', exact: true }).click().catch(() => undefined)
    const notice = page.locator('.session-notice')
    await expect(notice).toBeVisible()
    await expect(notice).toContainText('Connection lost')

    const noticeBox = (await notice.boundingBox())!
    const mainInner = await page.locator('main').evaluate(el => {
      const rect = el.getBoundingClientRect(), cs = getComputedStyle(el)
      const pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0
      return { x: rect.left + pl, width: rect.width - pl - pr }
    })
    const retryBox = (await notice.getByRole('button', { name: 'Retry connection', exact: true }).boundingBox())!
    expect(Math.abs(noticeBox.x - mainInner.x)).toBeLessThanOrEqual(2)
    expect(Math.abs(noticeBox.width - mainInner.width)).toBeLessThanOrEqual(2)
    expect(noticeBox.width).toBeGreaterThan(900)
    expect(retryBox.x + retryBox.width).toBeGreaterThan(noticeBox.x + noticeBox.width - 40)

    // Still centered and full-width when opening Settings
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeVisible()
    await expect(notice).toBeVisible()
    const settingsNoticeBox = (await notice.boundingBox())!
    expect(settingsNoticeBox.width).toBeGreaterThan(900)
    expect(Math.abs(settingsNoticeBox.x - mainInner.x)).toBeLessThanOrEqual(4)
    await page.unrouteAll({ behavior: 'wait' })
  } finally {
    await cleanup(request, directory)
  }
})

test('RC-BUG-02 & RC-BUG-03 & RC-BUG-04 & RC-BUG-05: User Details tiles, SoD Overview, Dashboard alignment, and Reports tiles', async ({ page, request }) => {
  const directory = await seedGovernance(request)
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#session=browser-test-session')

    // RC-BUG-04: Dashboard metric values align vertically across actionable and non-actionable rows
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    const overviewSection = page.locator('.dashboard-section').first()
    const valueRights = await overviewSection.locator('.info-row-value').evaluateAll(els =>
      els.map(el => Math.round(el.getBoundingClientRect().right)),
    )
    if (valueRights.length >= 2) {
      expect(Math.max(...valueRights) - Math.min(...valueRights)).toBeLessThanOrEqual(2)
    }

    // RC-BUG-02: User Details separates Role Review & Functional Groups into 50/50 tiles below User profile card
    await page.goto(`/#/users/user/${names.a}`)
    const profileCard = page.getByRole('region', { name: 'User profile', exact: true })
    const reviewTile = page.getByRole('region', { name: 'Role review progress', exact: true })
    const fgTile = page.getByRole('region', { name: 'Functional Group', exact: true })
    await expect(profileCard).toBeVisible()
    await expect(reviewTile).toBeVisible()
    await expect(fgTile).toBeVisible()
    await expect(profileCard.getByRole('region', { name: 'Role review progress', exact: true })).toHaveCount(0)
    await expect(profileCard.getByRole('region', { name: 'Functional Group', exact: true })).toHaveCount(0)

    const [pBox, rBox, fBox] = await Promise.all([profileCard.boundingBox(), reviewTile.boundingBox(), fgTile.boundingBox()])
    expect(rBox!.y).toBeGreaterThanOrEqual(pBox!.y + pBox!.height - 1)
    expect(Math.abs(rBox!.y - fBox!.y)).toBeLessThanOrEqual(2)
    expect(Math.abs(rBox!.width - fBox!.width)).toBeLessThanOrEqual(4)

    // Stack vertically at 375px
    await page.setViewportSize({ width: 375, height: 844 })
    const [rMob, fMob] = await Promise.all([reviewTile.boundingBox(), fgTile.boundingBox()])
    expect(fMob!.y).toBeGreaterThanOrEqual(rMob!.y + rMob!.height - 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)

    // RC-BUG-03: SoD Overview refinement at 1440px
    await page.setViewportSize({ width: 1440, height: 900 })
    await goTo(page, 'SoD')
    await expect(page.getByRole('heading', { name: 'Risk Exposure', exact: true })).toBeVisible()
    // Risk Exposure two-row layout with untruncated description and bar below
    const riskBarRow = page.locator('.chart-bars[data-layout="detailed"] .chart-row').first()
    await expect(riskBarRow).toBeVisible()
    const descStyle = await riskBarRow.locator('.chart-label-text').evaluate(el => {
      const s = getComputedStyle(el)
      return { overflow: s.overflow, clamp: s.webkitLineClamp, whiteSpace: s.whiteSpace }
    })
    expect(descStyle.clamp).toBe('none')
    expect(descStyle.whiteSpace).not.toBe('nowrap')
    const labelBox = (await riskBarRow.locator('.chart-label').boundingBox())!
    const trackBox = (await riskBarRow.locator('.chart-track').boundingBox())!
    expect(trackBox.y).toBeGreaterThanOrEqual(labelBox.y + labelBox.height - 2)

    // Reviews coverage bar & Evidence freshness 3 sections
    await expect(page.locator('.sod-reviews-progress')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Evidence timestamps', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Changes since previous refresh', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Catalogue coverage', exact: true })).toBeVisible()

    // RC-BUG-04: Reviews Overview header does not compress Account reviews title or button
    await goTo(page, 'Reviews')
    const accHeading = page.getByRole('heading', { name: 'Account reviews', exact: true })
    await expect(accHeading).toBeVisible()
    const hBox = (await accHeading.boundingBox())!
    expect(hBox.height).toBeLessThan(40)

    // RC-BUG-05: Reports discovery tiles are larger, vertical, untruncated, 3-col desktop / 1-col mobile
    await goTo(page, 'Reports')
    const tiles = page.locator('.report-tile')
    await expect(tiles.first()).toBeVisible()
    const firstTileBox = (await tiles.first().boundingBox())!
    expect(firstTileBox.height).toBeGreaterThanOrEqual(148)
    const tileDescClamp = await tiles.first().locator('.report-tile-desc').evaluate(el => getComputedStyle(el).webkitLineClamp)
    expect(tileDescClamp).toBe('none')
    const desktopCols = await page.locator('.reports-catalog-grid').first().evaluate(el =>
      getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length,
    )
    expect(desktopCols).toBe(3)

    await page.setViewportSize({ width: 375, height: 844 })
    const mobileCols = await page.locator('.reports-catalog-grid').first().evaluate(el =>
      getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length,
    )
    expect(mobileCols).toBe(1)
  } finally {
    await cleanup(request, directory)
  }
})

test('RC-BUG-06 & RC-BUG-07: Data Sources Browse host alignment and Source Health 2x2 layout', async ({ page, request }) => {
  const directory = await seedGovernance(request)
  try {
    await page.route('**/api/runtime', async route => {
      const resp = await route.fetch()
      const data = await resp.json()
      data.deployment_mode = 'server'
      await route.fulfill({ response: resp, json: data })
    })
    await page.route('**/api/server/sources/**', route =>
      route.fulfill({ json: { path: 'D:\\Exports\\roles.csv', host: 'AUTHLENS-SRV', authorization: 'approved_folder' } }),
    )
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#session=browser-test-session')
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()

    // RC-BUG-06: Browse host... aligned with CSV input on exact same row
    await page.getByRole('tab', { name: 'Data & Integrations', exact: true }).click()
    await page.getByRole('tab', { name: 'Data Sources', exact: true }).click()
    await page.getByText('File on the AuthLens host', { exact: true }).click()
    const browseBtn = page.getByRole('button', { name: /Browse host/ }).first()
    await expect(browseBtn).toBeVisible()
    const row = browseBtn.locator('xpath=ancestor::div[contains(@class,"input-action-row")][1]')
    const inputBox = (await row.locator('input').boundingBox())!
    const btnBox = (await browseBtn.boundingBox())!
    expect(Math.abs(inputBox.y - btnBox.y)).toBeLessThanOrEqual(2)
    expect(Math.abs(inputBox.height - btnBox.height)).toBeLessThanOrEqual(2)
    // Helper description sits underneath both input and button
    const descBox = (await row.locator('xpath=following-sibling::small[1]').boundingBox())!
    expect(descBox.y).toBeGreaterThanOrEqual(inputBox.y + inputBox.height - 1)

    // RC-BUG-07 (updated for 6 v2.1.0 sources): Source Health 3x2 grid on wide desktop, full-width Employee Directory CSV title, Enabled + Loaded status row below
    await page.getByRole('tab', { name: 'System & Maintenance', exact: true }).click()
    await page.getByRole('tab', { name: 'Health & Diagnostics', exact: true }).click()
    const sourceGrid = page.locator('.diagnostic-source-grid')
    await expect(sourceGrid).toBeVisible()
    const gridCols = await sourceGrid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length)
    expect(gridCols).toBe(3)

    const roleCard = sourceGrid.locator('.source-health-card').filter({ hasText: 'Role Catalogue CSV' })
    await expect(roleCard).toBeVisible()
    await expect(roleCard.locator('.source-health-statuses')).toContainText('Enabled')
    await expect(roleCard.locator('.source-health-statuses')).toContainText('Loaded')

    const empCard = sourceGrid.locator('.source-health-card').filter({ hasText: 'Employee Directory CSV' })
    await expect(empCard).toBeVisible()
    const titleBox = (await empCard.locator('.source-health-header h3').boundingBox())!
    const statusesBox = (await empCard.locator('.source-health-statuses').boundingBox())!
    expect(titleBox.height).toBeLessThan(32) // single line, no awkward wrap
    expect(statusesBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 2)
    await expect(empCard.locator('.source-health-statuses')).toContainText('Disabled')
    await expect(empCard.locator('.source-health-statuses')).toContainText('Not loaded')
  } finally {
    await cleanup(request, directory)
  }
})

test('RC-BUG-08 & RC-BUG-09: Users & Security tabs, readable audit operations, legacy route, and Apply stays open', async ({ page, request }) => {
  const directory = await seedGovernance(request)
  try {
    await mockAuthAdmin(page)
    await page.setViewportSize({ width: 1440, height: 900 })

    // Legacy bookmark #/settings/user-management opens Users & Security
    await page.goto('/#session=browser-test-session')
    await page.goto('/#/settings/user-management')
    await expect(page.locator('#settings-heading')).toHaveText('Users & Security')

    const subtabs = page.getByRole('tablist', { name: 'Users and security sections', exact: true })
    await expect(subtabs.getByRole('tab')).toHaveText(['Users', 'Session Management', 'Security Audit'])

    // Users tab uses 24-hour dd.MM.yyyy HH:mm timestamp
    await expect(page.getByRole('table', { name: 'Application accounts', exact: true })).toContainText(/\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}/)

    // Session Management change persists across switching tabs and Apply keeps Settings open with 1 notice
    await subtabs.getByRole('tab', { name: 'Session Management', exact: true }).click()
    await page.getByLabel('Inactivity timeout duration', { exact: true }).selectOption('60')
    await subtabs.getByRole('tab', { name: 'Security Audit', exact: true }).click()
    await expect(page.getByText(/You have unsaved changes in Session Management/)).toBeVisible()

    // Security Audit shows human-readable label and preserved Operation ID
    const auditTable = page.getByRole('table', { name: 'Security audit events', exact: true })
    await expect(auditTable).toContainText('Signed in')
    await expect(auditTable).toContainText('session.login')
    await expect(auditTable).toContainText('Inactivity timeout updated')
    await expect(auditTable).toContainText(/\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}/)

    // Apply settings saves, keeps Settings open on Security Audit (read-only tab hides clean actions bar), shows single success notice; Session Management shows Apply disabled
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click()
    await expect(page.getByText('Settings saved successfully.')).toHaveCount(1)
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeVisible()
    await expect(page.locator('#settings-heading')).toHaveText('Users & Security')
    await expect(subtabs.getByRole('tab', { name: 'Security Audit', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('button', { name: 'Apply settings', exact: true })).toHaveCount(0)
    await subtabs.getByRole('tab', { name: 'Session Management', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Apply settings', exact: true })).toBeDisabled()

    // Explicit Back to AuthLens exits Settings
    await page.getByRole('button', { name: 'Back to AuthLens', exact: true }).click()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeHidden()
  } finally {
    await cleanup(request, directory)
  }
})

test('RC-BUG-10: startup opens Dashboard by default for single-source setup and preserves explicit deep links', async ({ page, request }) => {
  const seeded = await seedSources(request, {
    roles: 'FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE\nFI,ZC:FI:TEST,Finance Test,ZS:FI:1,Child 1,ZC:FI:TEST,ZS:FI:1\n',
    role_tcodes: 'EFFECTIVE_ROLE,TCODE,TTEXT\nZS:FI:1,FB03,Display Document\n',
  })
  try {
    // Only Role Catalogue is loaded; optional sources are empty/disabled -> startup must land on Dashboard, not Settings
    await page.goto('/#session=browser-test-session')
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toHaveCount(0)

    // Explicit deep link stays on target route
    await page.goto('/#/reports')
    await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toHaveCount(0)

    // Fresh empty installation (has_usable_data: false) still opens Settings onboarding when no explicit route is given
    await page.route('**/api/configuration', async route => {
      const resp = await route.fetch()
      const data = await resp.json()
      data.has_usable_data = false
      await route.fulfill({ response: resp, json: data })
    })
    await page.goto('about:blank')
    await page.goto('/#session=browser-test-session')
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeVisible()
    await page.unrouteAll({ behavior: 'wait' })
  } finally {
    await seeded.cleanup()
  }
})

test('UIUX-BUG-01: password visibility toggle displays one button, responds on first click without shifting, and does not submit', async ({ page }) => {
  let loginSubmissions = 0
  await page.route('**/api/auth/state', route => route.fulfill({ json: { provider: 'local-sessions', setup_required: false } }))
  await page.route('**/api/auth/me', route => route.fulfill({ status: 401, json: { detail: 'Sign in required.', code: 'unauthenticated' } }))
  await page.route('**/api/auth/login', route => {
    loginSubmissions++
    return route.fulfill({ status: 401, json: { detail: 'Invalid credentials' } })
  })

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#session=browser-test-session')
  const passwordInput = page.getByLabel('Password', { exact: true })
  await expect(passwordInput).toBeVisible()
  await passwordInput.fill('SuperSecret!2026')

  const wrapper = passwordInput.locator('xpath=ancestor::span[contains(@class,"ui-password")][1]')
  await expect(wrapper.locator('button')).toHaveCount(1)
  const toggleBtn = wrapper.locator('button')
  await expect(toggleBtn).toHaveAttribute('type', 'button')

  const beforeInput = (await passwordInput.boundingBox())!
  const beforeBtn = (await toggleBtn.boundingBox())!

  // First click immediately shows password without layout shift or form submission
  await toggleBtn.click()
  await expect(passwordInput).toHaveAttribute('type', 'text')
  await expect(passwordInput).toHaveValue('SuperSecret!2026')
  const afterShowInput = (await passwordInput.boundingBox())!
  const afterShowBtn = (await toggleBtn.boundingBox())!
  expect(Math.abs(afterShowInput.y - beforeInput.y)).toBeLessThanOrEqual(1)
  expect(Math.abs(afterShowInput.height - beforeInput.height)).toBeLessThanOrEqual(1)
  expect(Math.abs(afterShowBtn.y - beforeBtn.y)).toBeLessThanOrEqual(1)
  expect(Math.abs(afterShowBtn.height - beforeBtn.height)).toBeLessThanOrEqual(1)
  expect(loginSubmissions).toBe(0)

  // Second click immediately masks password again
  await toggleBtn.click()
  await expect(passwordInput).toHaveAttribute('type', 'password')
  await expect(passwordInput).toHaveValue('SuperSecret!2026')
  expect(loginSubmissions).toBe(0)
  await page.unrouteAll({ behavior: 'wait' })
})

test('UIUX-BUG-02 & UIUX-BUG-03: logo navigates client-side to Dashboard, scrollbars are 11px and start below fixed header', async ({ page, request }) => {
  const directory = await seedGovernance(request)
  try {
    await page.setViewportSize({ width: 1440, height: 800 })
    await page.goto('/#session=browser-test-session')
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()

    // Mark client-side session sentinel to verify zero full-page reload
    await page.evaluate(() => {
      ;(window as Window & { __spaSentinel?: string }).__spaSentinel = 'alive'
    })

    // Navigate deep into User Details -> click company logo -> lands on Dashboard via client-side navigation
    await page.goto(`/#/users/user/${names.a}`)
    await expect(page.getByRole('region', { name: 'User profile', exact: true })).toBeVisible()
    const brandLink = page.getByRole('banner').getByRole('link', { name: 'Go to Dashboard', exact: true })
    await expect(brandLink).toBeVisible()
    await brandLink.click()
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    expect(await page.evaluate(() => (window as Window & { __spaSentinel?: string }).__spaSentinel)).toBe('alive')

    // Navigate to SoD -> click logo -> Dashboard
    await goTo(page, 'SoD')
    await expect(page.getByRole('heading', { name: 'Risk Exposure', exact: true })).toBeVisible()
    await brandLink.click()
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    expect(await page.evaluate(() => (window as Window & { __spaSentinel?: string }).__spaSentinel)).toBe('alive')

    // UIUX-BUG-03: Scrollbar size token is 11px, scroll region starts directly below stationary header
    const layoutMetrics = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('.app-header')!
      const scroller = document.querySelector<HTMLElement>('[data-app-scroll-container="true"]')!
      const scrollbarSize = getComputedStyle(document.documentElement).getPropertyValue('--scrollbar-size').trim()
      const hRect = header.getBoundingClientRect()
      const sRect = scroller.getBoundingClientRect()
      return { scrollbarSize, headerTop: hRect.top, headerBottom: hRect.bottom, scrollerTop: sRect.top, scrollerOverflowY: getComputedStyle(scroller).overflowY }
    })
    expect(layoutMetrics.scrollbarSize).toBe('11px')
    expect(layoutMetrics.headerTop).toBe(0)
    expect(Math.abs(layoutMetrics.scrollerTop - layoutMetrics.headerBottom)).toBeLessThanOrEqual(1)
    expect(layoutMetrics.scrollerOverflowY).toBe('auto')

    // Scrolling the main area keeps header fixed at y=0
    await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-app-scroll-container="true"]')!
      scroller.scrollTop = 250
    })
    const headerAfterScroll = await page.locator('.app-header').boundingBox()
    expect(headerAfterScroll!.y).toBe(0)

    // Light & dark responsive check across required widths without page-level horizontal overflow
    for (const theme of ['light', 'dark'] as const) {
      const cfg = (await (await request.get('/api/configuration', { headers })).json()).settings
      cfg.theme = theme
      await postConfiguration(request, cfg)
      await page.reload()
      for (const width of [375, 800, 1280, 1600, 1920]) {
        await page.setViewportSize({ width, height: 800 })
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
        expect(overflow, `page overflow at ${width}px (${theme})`).toBe(false)
      }
    }
  } finally {
    await cleanup(request, directory)
  }
})
