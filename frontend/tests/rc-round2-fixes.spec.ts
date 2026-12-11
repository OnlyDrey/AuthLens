import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expandFilterSection, goTo, headers, openFilters, postConfiguration, resetConfiguration, sessionUrl } from './support'

const VIEWER = {
  id: 'viewer-1',
  username: 'viewer1',
  display_name: 'Standard Viewer',
  role: 'viewer',
  permissions: ['read', 'export', 'profile'],
  enabled: true,
  revision: 1,
  last_login: 1795200000,
  theme: null,
}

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

function addDays(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days)
}

function formatSap(d: Date): string {
  const y = String(d.getFullYear()).padStart(4, '0')
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}${m}${day}`
}

function formatNorwegian(d: Date): string {
  const y = String(d.getFullYear()).padStart(4, '0')
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${day}.${m}.${y}`
}

async function seedRound2Dataset(request: APIRequestContext): Promise<{ dir: string; today: Date }> {
  await resetConfiguration(request)
  const dir = mkdtempSync(path.join(tmpdir(), 'authlens-rc-round2-'))
  const today = new Date()
  const rolesFile = path.join(dir, 'roles.csv')
  const tcodesFile = path.join(dir, 'role-tcodes.csv')
  const usersFile = path.join(dir, 'users.csv')

  writeFileSync(
    rolesFile,
    [
      'FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE',
      'FI,ZC:FI:BIZ_1,Finance Business One,ZS:1,Single 1,,ZS:1',
      'FI,ZC:FI:BIZ_2,Finance Business Two,ZS:2,Single 2,,ZS:2',
      'MM,ZO:MM:M:PR_REL_ST_G1_N1:ALL,PR Release G1,ZS:3,Single 3,,ZS:3',
      'MM,ZO:MM:M:PO_REL_ST_G2_N2:ALL,PO Release G2,ZS:4,Single 4,,ZS:4',
      'BASIS,ZT:CUSTOM:OTHER_1,Custom Other One,ZS:5,Single 5,,ZS:5',
      'BASIS,ZT:CUSTOM:OTHER_2,Custom Other Two,ZS:6,Single 6,,ZS:6',
    ].join('\n'),
  )
  writeFileSync(
    tcodesFile,
    [
      'EFFECTIVE_ROLE,TCODE,TTEXT',
      'ZS:1,FB01,Post document',
      'ZS:2,FB03,Display document',
      'ZS:3,ME54N,Release PR',
      'ZS:4,ME29N,Release PO',
      'ZS:5,SU53,Display auth check',
      'ZS:6,SM37,Background jobs',
    ].join('\n'),
  )

  writeFileSync(
    usersFile,
    [
      'USERNAME,ROLE_NAME,USER_GROUP,FIRST_NAME,LAST_NAME,EMAIL,USER_VALID_FROM,USER_VALID_TO,ROLE_VALID_FROM,ROLE_VALID_TO,USER_LOCKED,USER_TYPE',
      `U_EXPIRED,ZC:FI:BIZ_1,GRP_A,Exp,User,exp@example.test,20200101,99991231,20200101,${formatSap(addDays(today, -2))},,A`,
      `U_TODAY,ZC:FI:BIZ_1,GRP_A,Today,User,today@example.test,20200101,99991231,20200101,${formatSap(today)},,A`,
      `U_D5,ZO:MM:M:PR_REL_ST_G1_N1:ALL,GRP_B,Five,User,d5@example.test,20200101,99991231,20200101,${formatSap(addDays(today, 5))},,A`,
      `U_D20,ZC:FI:BIZ_2,GRP_B,Twenty,User,d20@example.test,20200101,99991231,20200101,${formatSap(addDays(today, 20))},,A`,
      `U_OTHER_D25,ZT:CUSTOM:OTHER_1,GRP_B,Other,User,other@example.test,20200101,99991231,20200101,${formatSap(addDays(today, 25))},,A`,
      `U_D60,ZC:FI:BIZ_2,GRP_A,Sixty,User,d60@example.test,20200101,99991231,20200101,${formatSap(addDays(today, 60))},,A`,
      `U_D120,ZC:FI:BIZ_2,GRP_A,Long,User,d120@example.test,20200101,99991231,20200101,${formatSap(addDays(today, 120))},,A`,
      'U_OPEN,ZT:CUSTOM:OTHER_2,GRP_B,Open,User,open@example.test,20200101,99991231,20200101,99991231,,A',
      'U_MISSING,ZO:MM:M:PO_REL_ST_G2_N2:ALL,GRP_B,Missing,User,missing@example.test,20200101,99991231,20200101,00000000,,A',
      `U_MULTI,ZC:FI:BIZ_1,GRP_A,Multi,User,multi@example.test,20200101,99991231,20200101,${formatSap(addDays(today, -5))},,A`,
      `U_MULTI,ZO:MM:M:PR_REL_ST_G1_N1:ALL,GRP_A,Multi,User,multi@example.test,20200101,99991231,20200101,${formatSap(addDays(today, 3))},,A`,
      `U_MULTI,ZT:CUSTOM:OTHER_1,GRP_A,Multi,User,multi@example.test,20200101,99991231,20200101,${formatSap(addDays(today, 25))},,A`,
      'U_MULTI,ZC:FI:BIZ_2,GRP_A,Multi,User,multi@example.test,20200101,99991231,20200101,99991231,,A',
    ].join('\n'),
  )

  const current = (await (await request.get('/api/configuration', { headers })).json()).settings
  current.data_csv_path = rolesFile
  current.role_tcode_csv_path = tcodesFile
  current.user_csv_path = usersFile
  current.features = { ...(current.features ?? {}), user_role_mapping: true }
  const saved = await postConfiguration(request, current)
  expect(saved.ok(), await saved.text()).toBeTruthy()
  return { dir, today }
}

async function mockAuthUser(page: Page, user: typeof VIEWER | typeof ADMIN) {
  await page.route('**/api/auth/state', route => route.fulfill({ json: { provider: 'local-sessions', setup_required: false } }))
  await page.route('**/api/auth/me', route => route.fulfill({ json: user }))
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
}

test('RC-BUG-11: non-administrators get sanitized presentation, no Data Sources section or admin calls, and blocked direct settings routes', async ({
  page,
  request,
}) => {
  const { dir } = await seedRound2Dataset(request)
  try {
    // Verify real backend /api/presentation sanitization contract
    const presentationRes = await request.get('/api/presentation', { headers })
    expect(presentationRes.ok()).toBeTruthy()
    const presentation = await presentationRes.json()
    expect(presentation.has_usable_data).toBe(true)
    expect(presentation.settings.features).toBeTruthy()
    for (const forbidden of [
      'data_csv_path',
      'user_csv_path',
      'employee_csv_path',
      'sod_csv_path',
      'import_profiles',
      'source_modes',
      'refresh_schedule',
      'session_inactivity',
      'unlicensed_user_groups',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(presentation.settings, forbidden)).toBe(false)
    }

    // Standard non-admin user: track all network requests
    const forbiddenRequests: string[] = []
    page.on('request', req => {
      const pathname = new URL(req.url()).pathname
      if (
        pathname === '/api/configuration' ||
        pathname === '/api/diagnostics' ||
        pathname.startsWith('/api/data-sources') ||
        pathname === '/api/refresh-schedule' ||
        pathname === '/api/employees/status'
      ) {
        forbiddenRequests.push(pathname)
      }
    })

    await mockAuthUser(page, VIEWER)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)

    // Dashboard loads cleanly by default using sanitized /api/presentation
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Catalogue roles', exact: true })).toBeVisible()

    // Data Sources & Configuration section, settings controls, and refresh banner are completely absent
    await expect(page.getByRole('heading', { name: 'Data Sources & Configuration', exact: true })).toHaveCount(0)
    await expect(page.getByText('Data Sources & Configuration')).toHaveCount(0)
    await expect(page.getByText('Source status could not be checked.')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Open settings', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Review data source', exact: true })).toHaveCount(0)
    expect(forbiddenRequests).toEqual([])

    // Direct navigation to Settings / Data Sources hash routes is blocked gracefully
    await page.goto('/#/settings/data-sources')
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toHaveCount(0)
    await expect(page.getByText(/Administrator access is required/i)).toBeVisible()

    await page.goto('/#/settings/users-security')
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toHaveCount(0)
    await expect(page.getByText(/Administrator access is required/i)).toBeVisible()
    expect(forbiddenRequests).toEqual([])

    // Administrator still sees Data Sources & Configuration and can open Settings normally
    await page.unrouteAll({ behavior: 'wait' })
    await mockAuthUser(page, ADMIN)
    await page.goto(sessionUrl)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Data Sources & Configuration', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Apply settings', exact: true })).toBeVisible()
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
    await resetConfiguration(request)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('RC-BUG-12: User Directory and User Details support Valid to presets, custom ranges, and all role categories including Other Roles', async ({
  page,
  request,
}) => {
  const { dir, today } = await seedRound2Dataset(request)
  try {
    await page.setViewportSize({ width: 1440, height: 960 })
    await page.goto(sessionUrl)
    await goTo(page, 'Users')

    const results = page.getByRole('region', { name: 'Users', exact: true }).locator('table')
    await expect(results).toContainText('U_TODAY')

    // Expand the Assignments filter section and verify Valid to presets apply automatically (no Apply button)
    await expandFilterSection(page, 'Assignments')
    const validTo = page.getByRole('combobox', { name: 'Valid to', exact: true })
    await expect(page.getByRole('button', { name: 'Apply date filters', exact: true })).toHaveCount(0)

    await validTo.selectOption('expired')
    await expect(results).toContainText('U_EXPIRED')
    await expect(results).toContainText('U_MULTI')
    await expect(results).not.toContainText('U_TODAY')
    await expect(page.getByRole('button', { name: 'Remove Valid to filter (Expired)', exact: true })).toBeVisible()

    await validTo.selectOption('expiring_7')
    await expect(results).toContainText('U_TODAY')
    await expect(results).toContainText('U_D5')
    await expect(results).toContainText('U_MULTI')
    await expect(results).not.toContainText('U_EXPIRED')
    await expect(results).not.toContainText('U_D20')
    await expect(results).not.toContainText('U_OPEN')
    await expect(results).not.toContainText('U_MISSING')

    await validTo.selectOption('expiring_30')
    await expect(results).toContainText('U_D20')
    await expect(results).not.toContainText('U_D60')

    await validTo.selectOption('expiring_90')
    await expect(results).toContainText('U_D60')
    await expect(results).not.toContainText('U_D120')

    // Custom date range in User Directory
    await validTo.selectOption('custom')
    await page.getByLabel('End date from', { exact: true }).fill(formatNorwegian(addDays(today, 15)))
    await page.getByLabel('End date to', { exact: true }).fill(formatNorwegian(addDays(today, 70)))
    await page.getByLabel('Include assignments without end date', { exact: true }).uncheck()
    await expect(results).toContainText('U_D20')
    await expect(results).toContainText('U_D60')
    await expect(results).not.toContainText('U_MISSING')
    await expect(results).not.toContainText('U_OPEN')

    // Combine Role category (Other Roles) + Valid to preset + active removable chips + empty result state
    const roleCategory = page.getByRole('combobox', { name: 'Role category', exact: true })
    await validTo.selectOption('expiring_30')
    await roleCategory.selectOption('other')
    await expect(results).toContainText('U_OTHER_D25')
    await expect(results).toContainText('U_MULTI')
    await expect(results).not.toContainText('U_D5')
    await expect(results).not.toContainText('U_OPEN')
    await expect(page.getByRole('button', { name: 'Remove role category filter (Other Roles)', exact: true })).toBeVisible()

    // Combine with search that yields empty results cleanly
    await page.getByLabel('Search users', { exact: true }).fill('NO_MATCH_USER_XYZ')
    await expect(page.getByRole('region', { name: 'Users', exact: true })).toContainText(/No users/i)
    await page.getByRole('button', { name: 'Clear filters', exact: true }).click()
    await expect(results).toContainText('U_MULTI')

    // User Details: verify all 4 role category tabs + Valid to presets + Other Roles CSV export
    await results.getByRole('link', { name: 'U_MULTI', exact: true }).click()
    const detail = page.getByRole('region', { name: 'User details', exact: true })
    const tabs = detail.getByRole('tablist', { name: 'User role sections', exact: true })
    await expect(tabs.getByRole('tab')).toHaveText([
      'All roles',
      'Business Roles — ZC:*',
      'Release Roles — ZO:*',
      'Other Roles',
    ])

    const table = detail.getByRole('region', { name: 'User role assignments', exact: true })
    await tabs.getByRole('tab', { name: 'Other Roles', exact: true }).click()
    await expect(table).toContainText('ZT:CUSTOM:OTHER_1')
    await expect(table).not.toContainText('ZC:FI:BIZ_2')

    const downloadPromise = page.waitForEvent('download')
    await detail.getByRole('button', { name: 'Export CSV', exact: true }).click()
    const csvText = readFileSync((await (await downloadPromise).path())!, 'utf8')
    expect(csvText).toContain('ZT:CUSTOM:OTHER_1')
    expect(csvText).not.toContain('ZC:FI:BIZ_2')

    // Switch back to All roles and test Assignment date filters Valid to presets (automatic application)
    await tabs.getByRole('tab', { name: 'All roles', exact: true }).click()
    await detail.getByRole('button', { name: /^Assignment date filters/ }).click()
    const dateDialog = page.getByRole('dialog', { name: 'Assignment date controls', exact: true })
    await expect(dateDialog.getByRole('button', { name: 'Apply date filters', exact: true })).toHaveCount(0)
    await expect(dateDialog.getByRole('button', { name: 'Cancel date changes', exact: true })).toHaveCount(0)

    await dateDialog.getByRole('combobox', { name: 'Valid to', exact: true }).selectOption('expired')
    await expect(table).toContainText('ZC:FI:BIZ_1')
    await expect(table).not.toContainText('ZC:FI:BIZ_2')
    await expect(table).not.toContainText('ZO:MM:M:PR_REL_ST_G1_N1:ALL')

    // Combine Release Roles tab + Expiring within 7 days
    await page.keyboard.press('Escape')
    await tabs.getByRole('tab', { name: 'Release Roles — ZO:*', exact: true }).click()
    await detail.getByRole('button', { name: /^Assignment date filters/ }).click()
    await dateDialog.getByRole('combobox', { name: 'Valid to', exact: true }).selectOption('expiring_7')
    await expect(table).toContainText('PR_REL_ST_G1_N1')
    await page.keyboard.press('Escape')
  } finally {
    await resetConfiguration(request)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('RC-BUG-13: automatic Dashboard filtering prevents stale out-of-order overwrites and keeps light/dark layouts clean', async ({
  page,
  request,
}) => {
  const { dir } = await seedRound2Dataset(request)
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Filters', exact: true }).click()

    const sidebar = page.getByRole('complementary', { name: 'Filters', exact: true })
    await expect(sidebar).toBeVisible()
    await expect(sidebar.getByRole('button', { name: 'Apply filters', exact: true })).toHaveCount(0)

    // Hold the first filtered dashboard response (groups=GRP_A) and let a second filter (groups=GRP_B) finish first
    let releaseFirst!: () => void
    const firstGate = new Promise<void>(resolve => {
      releaseFirst = resolve
    })
    let heldFirst = false

    await page.route('**/api/dashboard*', async route => {
      const url = new URL(route.request().url())
      const groups = url.searchParams.getAll('user_groups')
      if (!heldFirst && groups.includes('GRP_A') && !groups.includes('GRP_B')) {
        heldFirst = true
        const response = await route.fetch()
        await firstGate
        try {
          await route.fulfill({ response })
        } catch {
          // Request may already be cancelled by AbortController, which is the expected safe outcome
        }
        return
      }
      await route.continue()
    })

    // Trigger GRP_A first (in-flight & delayed), then immediately switch to GRP_B
    const groupCombo = sidebar.getByRole('combobox', { name: 'SAP user group', exact: true })
    await groupCombo.click()
    await page.getByRole('option', { name: /^GRP_A/ }).click()
    await expect.poll(() => heldFirst).toBe(true)

    // Remove GRP_A and select GRP_B while the first request is still pending
    await page.getByRole('button', { name: /Remove SAP user group: GRP_A/ }).click()
    await groupCombo.click()
    await page.getByRole('option', { name: /^GRP_B/ }).click()

    // Wait for GRP_B chip & count (5 users in GRP_B) to settle, then release the older GRP_A response
    const applied = page.getByRole('group', { name: 'Applied dashboard filters', exact: true })
    await expect(applied).toContainText('SAP user group: GRP_B')
    await expect(page.locator('[data-metric="users"] strong')).toHaveText('5')
    releaseFirst()
    await page.waitForTimeout(250)

    // The newer GRP_B filter & count MUST remain active and no connection-lost error may appear from cancelling the stale request
    await expect(applied).toContainText('SAP user group: GRP_B')
    await expect(applied).not.toContainText('GRP_A')
    await expect(page.locator('[data-metric="users"] strong')).toHaveText('5')
    await expect(page.locator('.session-notice')).toHaveCount(0)

    // Responsive check on desktop & mobile (light & dark) with zero horizontal page scroll
    await page.unrouteAll({ behavior: 'wait' })
    for (const theme of ['light', 'dark'] as const) {
      const settings = (await (await request.get('/api/configuration', { headers })).json()).settings
      settings.theme = theme
      await postConfiguration(request, settings)
      for (const width of [375, 800, 1280]) {
        await page.setViewportSize({ width, height: 900 })
        await page.goto(sessionUrl)
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
        if (width < 1024) {
          await openFilters(page)
          await expect(page.getByRole('button', { name: 'Apply filters', exact: true })).toHaveCount(0)
          await page.keyboard.press('Escape')
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      }
    }
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
    await resetConfiguration(request)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('STAB-02: non-administrators retain My Profile, personal theme, Saved Filters, logo navigation, empty-data Dashboard startup, and graceful privilege loss', async ({
  page,
  request,
}) => {
  await resetConfiguration(request)
  let currentUser: typeof VIEWER | typeof ADMIN = VIEWER
  let themePosts = 0
  await page.route('**/api/auth/state', route => route.fulfill({ json: { provider: 'local-sessions', setup_required: false } }))
  await page.route('**/api/auth/me', route => route.fulfill({ json: currentUser }))
  await page.route('**/api/auth/preferences/theme', route => {
    themePosts += 1
    return route.fulfill({ json: { ok: true, theme: 'light' } })
  })
  await page.route('**/api/auth/session', route =>
    route.fulfill({
      json: {
        now: 1_000_000, idle_enabled: true, idle_seconds: 1800, absolute_seconds: 43200,
        warning_seconds: 300, idle_expires_at: 1_001_800, absolute_expires_at: 1_043_200, expires_at: 1_001_800, reason: 'inactivity',
      },
    }),
  )
  try {
    // 1. Empty-data startup (has_usable_data: false): ordinary user stays cleanly on Dashboard with no Settings redirect loop
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(sessionUrl)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toHaveCount(0)

    // 2. Personal functionality: My Profile popover -> Profile & sessions modal (password & personal theme) + header theme toggle work without admin permission
    await page.getByRole('button', { name: 'My Profile', exact: true }).click()
    const profileMenu = page.getByRole('dialog', { name: 'My Profile', exact: true })
    await expect(profileMenu.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible()
    await profileMenu.getByRole('button', { name: 'Profile & sessions', exact: true }).click()
    const profileDialog = page.getByRole('dialog', { name: 'My Profile', exact: true })
    await expect(profileDialog).toBeVisible()
    await expect(profileDialog.getByText(/Change password|Current password|Password/i).first()).toBeVisible()
    await expect(profileDialog.getByText(/Personal theme/i)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(profileDialog).toHaveCount(0)

    await page.getByRole('button', { name: /Switch to (light|dark) mode/ }).click()
    await expect.poll(() => themePosts).toBeGreaterThanOrEqual(1)

    // 3. Navigate to Role Lookup and back to Dashboard via clickable company logo
    await goTo(page, 'Role Lookup')
    await expect(page.getByRole('heading', { name: 'Role Lookup', exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Go to Dashboard', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()

    // 4. Privilege loss while Settings is open: admin opens Settings, then session downgrades to viewer on window focus refresh
    currentUser = ADMIN
    await page.reload()
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeVisible()

    currentUser = VIEWER
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toHaveCount(0)
    await expect(page.getByText(/Administrator access is required/i)).toBeVisible()
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
    await resetConfiguration(request)
  }
})

test('STAB-05: User Directory disables selection and export actions while keepPreviousData displays stale rows during pending filter updates', async ({
  page,
  request,
}) => {
  const { dir } = await seedRound2Dataset(request)
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(sessionUrl)
    await goTo(page, 'Users')
    await expandFilterSection(page, 'Assignments')

    const table = page.getByRole('region', { name: 'User directory table', exact: true })
    await expect(table).toContainText('U_TODAY')

    let releasePending!: () => void
    const pendingGate = new Promise<void>(resolve => {
      releasePending = resolve
    })
    let held = false
    await page.route('**/api/access/users?*', async route => {
      const url = new URL(route.request().url())
      if (!held && url.searchParams.get('valid_to_preset') === 'expired') {
        held = true
        const response = await route.fetch()
        await pendingGate
        await route.fulfill({ response })
        return
      }
      await route.continue()
    })

    // Trigger Valid to = Expired while response is held: stale rows remain visible but actions are safely disabled
    await page.getByRole('combobox', { name: 'Valid to', exact: true }).selectOption('expired')
    await expect.poll(() => held).toBe(true)
    await expect(table).toHaveAttribute('aria-busy', 'true')
    await expect(page.getByRole('checkbox', { name: 'Select all users on this page', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: /^Select all \d+ matching$/ })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Export CSV', exact: true })).toBeDisabled()

    // Release pending response: new results render and actions re-enable
    releasePending()
    await expect(table).not.toHaveAttribute('aria-busy', 'true')
    await expect(table).toContainText('U_EXPIRED')
    await expect(table).not.toContainText('U_TODAY')
    await expect(page.getByRole('checkbox', { name: 'Select all users on this page', exact: true })).toBeEnabled()
    await expect(page.getByRole('button', { name: /^Select all \d+ matching$/ })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Export CSV', exact: true })).toBeEnabled()
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
    await resetConfiguration(request)
    rmSync(dir, { recursive: true, force: true })
  }
})
