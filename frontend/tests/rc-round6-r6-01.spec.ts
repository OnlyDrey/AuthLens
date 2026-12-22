import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { seedSources, sessionUrl, type SeededSources } from './support'

const EVIDENCE_DIR = process.env.RC_ROUND6_EVIDENCE_DIR || ''

async function capture(page: Page, name: string) {
  if (!EVIDENCE_DIR) return
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  await page.screenshot({ path: path.join(EVIDENCE_DIR, `${name}.png`), fullPage: false })
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  const current = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  if (current !== theme) {
    const toggle = page.getByRole('button', { name: /Switch to (light|dark)/i })
    await expect(toggle).toBeVisible()
    await toggle.click()
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme)
  }
}

interface MockAccount {
  id: string
  username: string
  display_name: string
  role: 'administrator' | 'reviewer' | 'viewer'
  permissions: string[]
  access_scope: 'all' | 'selected' | 'none'
  access_groups: string[]
}

const ADMIN: MockAccount = {
  id: 'adm1',
  username: 'admin',
  display_name: 'System Admin',
  role: 'administrator',
  permissions: ['accounts', 'admin', 'approve', 'export', 'profile', 'read', 'review'],
  access_scope: 'all',
  access_groups: [],
}

const RESTRICTED_REVIEWER: MockAccount = {
  id: 'rev-fin',
  username: 'reviewer.fin',
  display_name: 'Finance Reviewer',
  role: 'reviewer',
  permissions: ['approve', 'export', 'profile', 'read', 'review'],
  access_scope: 'selected',
  access_groups: ['GRP_FIN'],
}

const EMPTY_SCOPE_REVIEWER: MockAccount = {
  id: 'rev-none',
  username: 'reviewer.none',
  display_name: 'Unassigned Reviewer',
  role: 'reviewer',
  permissions: ['approve', 'export', 'profile', 'read', 'review'],
  access_scope: 'none',
  access_groups: [],
}

const VIEWER: MockAccount = {
  id: 'vw1',
  username: 'viewer.fin',
  display_name: 'Finance Viewer',
  role: 'viewer',
  permissions: ['export', 'profile', 'read'],
  access_scope: 'selected',
  access_groups: ['GRP_FIN'],
}

function makeDashboardPayload(account: MockAccount) {
  const isAdmin = account.role === 'administrator'
  const canReview = isAdmin || account.role === 'reviewer'
  const isRestricted = account.access_scope === 'selected'
  const isEmpty = account.access_scope === 'none'

  const usersCount = isEmpty ? 0 : isRestricted ? 4 : 10
  const matchedCount = isEmpty ? null : isRestricted ? 2 : 5
  const missingCount = isEmpty ? null : isRestricted ? 1 : 3
  const ambiguousCount = isEmpty ? null : isRestricted ? 1 : 2
  const positionChangesCount = isEmpty ? 0 : isRestricted ? 1 : 3
  const coverageTotal = isEmpty ? 0 : isRestricted ? 4 : 10
  const emptyReason = isEmpty ? 'No SAP users are within your configured SAP User Group access scope.' : null

  const metrics: Record<string, unknown>[] = [
    { id: 'roles', label: 'Catalogue roles', value: 12, destination: 'roles', context: 'Open the complete role catalogue.', unavailable_reason: null },
    { id: 'areas', label: 'Enabled SAP areas', value: 3, destination: 'roles', context: 'Open Role Lookup.', unavailable_reason: null },
    { id: 'mappings', label: 'Role/T-code mappings', value: 36, destination: 'roles', context: 'Distinct role/code pairs.', unavailable_reason: null },
    { id: 'users', label: 'SAP users', value: usersCount, destination: 'users', context: 'Open SAP users.', unavailable_reason: null },
    { id: 'assignments', label: 'Role assignment records', value: usersCount * 2, destination: 'users', context: 'All imported intervals.', unavailable_reason: null },
    { id: 'assigned_users', label: 'Users with assignments', value: usersCount, destination: 'users', context: 'Users with assignments.', unavailable_reason: null },
    { id: 'releases', label: 'Release roles', value: isEmpty ? 0 : 2, destination: 'releases', context: 'Distinct release roles.', unavailable_reason: null },
    { id: 'expired', label: 'Expired assignment records', value: 0, destination: 'users', context: 'Expired assignments.', unavailable_reason: null },
    { id: 'future', label: 'Future assignment records', value: 0, destination: 'users', context: 'Future assignments.', unavailable_reason: null },
    { id: 'account_review', label: 'Accounts requiring review', value: isEmpty ? 0 : isRestricted ? 2 : 5, destination: 'review', context: 'Account review.', unavailable_reason: null },
    { id: 'reviewed', label: 'Completed reviews', value: isEmpty ? 0 : 1, destination: 'review', context: 'Completed reviews.', unavailable_reason: null },
    { id: 'pending', label: 'Pending reviews', value: isEmpty ? 0 : Math.max(0, usersCount - 1), destination: 'review', context: 'Pending reviews.', unavailable_reason: null },
    { id: 'outdated', label: 'Outdated reviews', value: 0, destination: 'review', context: 'Outdated reviews.', unavailable_reason: null },
    { id: 'ad_disabled_open', label: 'AD disabled / SAP valid and unlocked', value: 0, destination: 'review', context: 'AD disabled / SAP active.', unavailable_reason: null },
  ]

  if (isAdmin) {
    metrics.push({ id: 'employees', label: 'Employee Directory records', value: 12, destination: 'employees', context: 'Open directory import.', unavailable_reason: null })
  }
  if (canReview) {
    metrics.push(
      { id: 'email_matches', label: 'Matched SAP identities', value: matchedCount, destination: 'review', context: `Exact matches of ${coverageTotal} SAP identities; open them in Account Review.`, unavailable_reason: emptyReason },
      { id: 'directory_missing', label: 'Missing matches', value: missingCount, destination: 'review', context: 'SAP users without an email or whose email is not in the directory; open them in Account Review.', unavailable_reason: emptyReason },
      { id: 'directory_ambiguous', label: 'Ambiguous matches', value: ambiguousCount, destination: 'review', context: 'Duplicate directory emails or SAP emails shared by several users; open them in Account Review.', unavailable_reason: emptyReason },
      { id: 'unresolved', label: 'Missing or ambiguous directory matches', value: isEmpty ? null : (missingCount ?? 0) + (ambiguousCount ?? 0), destination: 'review', context: 'Missing or ambiguous matches; open them in Account Review.', unavailable_reason: emptyReason },
      { id: 'position_changes', label: 'Users requiring review — Position changes', value: positionChangesCount, destination: 'review', context: 'Department or job title changed between Employee Directory imports and not yet reviewed; opens Position Changes.', unavailable_reason: null },
    )
  }

  return {
    metrics,
    review_population: usersCount,
    scope: {
      user_filters_applied: false,
      access_scope_empty: isEmpty,
      organizational_basis: 'current',
      access_semantics: 'user_population',
      role_distribution: 'catalogue',
      global_metrics: isAdmin ? ['roles', 'areas', 'mappings', 'employees'] : ['roles', 'areas', 'mappings'],
    },
    population_usernames: null,
    role_distribution: { FI: 6, MM: 4, SD: 2 },
    assignment_distribution: { '0–5': usersCount, '6–10': 0, '11–20': 0, '21–30': 0, '31+': 0 },
    last_successful_refresh: isAdmin ? '2026-12-04T12:00:00Z' : null,
    source_warning: null,
    coverage_total: canReview ? coverageTotal : null,
    sources: isAdmin
      ? [
          { id: 'roles', name: 'Role Catalogue', enabled: true, configured: true, available: true, last_import: '2026-12-04T12:00:00Z', last_checked: '2026-12-04T12:00:00Z' },
          { id: 'users', name: 'User–Role Mapping', enabled: true, configured: true, available: true, last_import: '2026-12-04T12:00:00Z', last_checked: '2026-12-04T12:00:00Z' },
          { id: 'employees', name: 'Employee Directory', enabled: true, configured: true, available: true, last_import: '2026-12-04T12:00:00Z', last_checked: '2026-12-04T12:00:00Z' },
        ]
      : null,
    as_of: '2026-12-04T12:00:00Z',
    notice: 'Current local snapshots only; no historical trends or effective-authorization claims.',
  }
}

async function setupMockServer(page: Page, initialAccount: MockAccount) {
  let currentAccount = initialAccount
  let mockTheme: 'light' | 'dark' = 'light'
  const forbiddenRequests: string[] = []

  page.on('request', req => {
    if (currentAccount.role === 'administrator') return
    const pathname = new URL(req.url()).pathname
    if (
      pathname === '/api/data-health' ||
      pathname === '/api/employees/status' ||
      pathname === '/api/configuration' ||
      pathname === '/api/diagnostics' ||
      pathname.startsWith('/api/data-sources') ||
      pathname === '/api/refresh-schedule'
    ) {
      forbiddenRequests.push(pathname)
    }
  })

  await page.route('**/api/auth/state', route => route.fulfill({ json: { provider: 'local-sessions', setup_required: false } }))
  await page.route('**/api/auth/me', route =>
    route.fulfill({
      json: {
        ...currentAccount,
        enabled: true,
        revision: 1,
        last_login: Math.floor(Date.now() / 1000),
        theme: mockTheme,
        default_theme: 'light',
      },
    }),
  )
  await page.route('**/api/auth/session', route =>
    route.fulfill({
      json: {
        now: Math.floor(Date.now() / 1000),
        idle_enabled: true,
        idle_seconds: 1800,
        absolute_seconds: 43200,
        warning_seconds: 300,
        idle_expires_at: Math.floor(Date.now() / 1000) + 1800,
        absolute_expires_at: Math.floor(Date.now() / 1000) + 43200,
        expires_at: Math.floor(Date.now() / 1000) + 1800,
        reason: 'inactivity',
      },
    }),
  )
  await page.route('**/api/auth/preferences/theme', route => {
    const payload = route.request().postDataJSON() as { theme?: 'light' | 'dark' } | null
    if (payload?.theme === 'light' || payload?.theme === 'dark') mockTheme = payload.theme
    return route.fulfill({ json: { theme: mockTheme } })
  })
  await page.route('**/api/dashboard**', route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/dashboard') {
      return route.fulfill({ json: makeDashboardPayload(currentAccount) })
    }
    return route.continue()
  })

  return {
    switchAccount(next: MockAccount) {
      currentAccount = next
      forbiddenRequests.length = 0
    },
    forbiddenRequests,
  }
}

const ROLES_CSV = 'FUNCTION_KEY;ROLE_BASE;ROLE_TEXT;CHILD_BASE;CHILD_TEXT;PARENT_ROLE;EFFECTIVE_ROLE\nFI;ZC:FI:AP_CLERK:ENK;Accounts Payable Clerk;ZS:FI:AP1;AP Post;ZC:FI:AP_CLERK:ENK;ZS:FI:AP1\n'
const ROLE_TCODES_CSV = 'EFFECTIVE_ROLE;TCODE;TTEXT\nZS:FI:AP1;FB60;Enter Incoming Invoices\n'
const USERS_CSV = 'USERNAME;ROLE_NAME;USER_GROUP;FIRST_NAME;LAST_NAME;EMAIL;USER_VALID_FROM;USER_VALID_TO;ROLE_VALID_FROM;ROLE_VALID_TO;USER_LOCKED;USER_TYPE\nFIN_M1;ZC:FI:AP_CLERK:ENK;GRP_FIN;Fina;One;fin1@example.test;20200101;99991231;20200101;99991231;;A\n'

test.describe('AuthLens 2.0.0 R6-01 – Directory & Identity Health Reviewer Access', () => {
  let seeded: SeededSources | null = null

  test.beforeEach(async ({ request }) => {
    seeded = await seedSources(request, { roles: ROLES_CSV, role_tcodes: ROLE_TCODES_CSV, users: USERS_CSV })
  })

  test.afterEach(async () => {
    if (seeded) {
      await seeded.cleanup()
      seeded = null
    }
  })

  test('Administrator sees Directory & Identity Health with unrestricted stats and Data Sources & Configuration', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setupMockServer(page, ADMIN)
    await page.goto(sessionUrl)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await setTheme(page, 'light')

    const card = page.getByRole('region', { name: 'Directory & Identity Health', exact: true })
    await expect(card).toBeVisible()
    await expect(page.getByRole('region', { name: 'Directory & Data Health', exact: true })).toHaveCount(0)
    await expect(card).toContainText('50.0%')
    await expect(card).toContainText('5 of 10 SAP identities matched to the Employee Directory.')
    await expect(card.getByRole('button', { name: /^Matched identities:/ })).toContainText('5')
    await expect(card.getByRole('button', { name: /^Missing matches:/ })).toContainText('3')
    await expect(card.getByRole('button', { name: /^Ambiguous matches:/ })).toContainText('2')
    await expect(card.getByRole('button', { name: 'Position changes', exact: true })).toContainText('3')
    await expect(page.getByRole('region', { name: 'Data Sources & Configuration', exact: true })).toBeVisible()

    // Tooltip describes identity matching and position changes rather than administrative source health
    await card.getByRole('button', { name: /About Directory & Identity Health/i }).click()
    await expect(page.getByText(/Shows how SAP identities in your authorized scope match records in the Employee Directory/i)).toBeVisible()
    await page.keyboard.press('Escape')

    await capture(page, 'r6-01-dashboard-admin-light')
    await setTheme(page, 'dark')
    await capture(page, 'r6-01-dashboard-admin-dark')
  })

  test('Restricted Reviewer sees scoped Directory & Identity Health, authorized drilldowns, and zero admin exposure', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const server = await setupMockServer(page, RESTRICTED_REVIEWER)
    await page.goto(sessionUrl)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await setTheme(page, 'light')

    const card = page.getByRole('region', { name: 'Directory & Identity Health', exact: true })
    await expect(card).toBeVisible()
    await expect(card).toContainText('50.0%')
    await expect(card).toContainText('2 of 4 SAP identities matched to the Employee Directory.')
    await expect(card.getByRole('button', { name: /^Matched identities:/ })).toContainText('2')
    await expect(card.getByRole('button', { name: /^Missing matches:/ })).toContainText('1')
    await expect(card.getByRole('button', { name: /^Ambiguous matches:/ })).toContainText('1')
    await expect(card.getByRole('button', { name: 'Position changes', exact: true })).toContainText('1')

    // Admin-only sections and settings are completely absent and zero admin requests occurred
    await expect(page.getByRole('region', { name: 'Data Sources & Configuration', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Open settings', exact: true })).toHaveCount(0)
    expect(server.forbiddenRequests).toEqual([])

    await capture(page, 'r6-01-dashboard-restricted-reviewer-light')
    await setTheme(page, 'dark')
    await capture(page, 'r6-01-dashboard-restricted-reviewer-dark')
    await setTheme(page, 'light')

    // Verify all 4 drilldowns land on authorized operational views with matching filters
    await card.getByRole('button', { name: /^Matched identities:/ }).click()
    await expect(page).toHaveURL(/#\/reviews\/account-review/)
    await expect(page.getByRole('button', { name: 'Remove review finding Reliably matched identities', exact: true })).toBeVisible()
    await page.goBack()

    await card.getByRole('button', { name: /^Missing matches:/ }).click()
    await expect(page).toHaveURL(/#\/reviews\/account-review/)
    await expect(page.getByRole('button', { name: 'Remove review finding Missing directory matches', exact: true })).toBeVisible()
    await page.goBack()

    await card.getByRole('button', { name: /^Ambiguous matches:/ }).click()
    await expect(page).toHaveURL(/#\/reviews\/account-review/)
    await expect(page.getByRole('button', { name: 'Remove review finding Ambiguous directory matches', exact: true })).toBeVisible()
    await page.goBack()

    await card.getByRole('button', { name: 'Position changes', exact: true }).click()
    await expect(page).toHaveURL(/#\/reviews\/position-changes/)
    await expect(page.getByRole('heading', { name: 'Position Changes', exact: true })).toBeVisible()
    expect(server.forbiddenRequests).toEqual([])
  })

  test('Empty-scope Reviewer gets safe empty state without misleading percentage or active empty drilldown', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const server = await setupMockServer(page, EMPTY_SCOPE_REVIEWER)
    await page.goto(sessionUrl)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await setTheme(page, 'light')

    const card = page.getByRole('region', { name: 'Directory & Identity Health', exact: true })
    await expect(card).toBeVisible()
    await expect(card.locator('[data-metric="directory_match_quality"]')).toHaveCount(0)
    await expect(card).not.toContainText('%')
    await expect(card).toContainText('No SAP users are within your configured SAP User Group access scope.')
    // Position changes row renders as non-interactive status row (not a clickable button) when scope is empty
    await expect(card.getByRole('button', { name: 'Position changes', exact: true })).toHaveCount(0)
    await expect(card.getByRole('list', { name: 'Position changes', exact: true })).toContainText('Position changes')
    await expect(card.getByRole('list', { name: 'Position changes', exact: true })).toContainText('0')
    await expect(page.getByRole('region', { name: 'Data Sources & Configuration', exact: true })).toHaveCount(0)
    expect(server.forbiddenRequests).toEqual([])

    await capture(page, 'r6-01-dashboard-empty-scope-reviewer-light')
    await setTheme(page, 'dark')
    await capture(page, 'r6-01-dashboard-empty-scope-reviewer-dark')
  })

  test('Viewer does not see Directory & Identity Health, grid packs cleanly, and account switching clears cached statistics', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const server = await setupMockServer(page, RESTRICTED_REVIEWER)
    await page.goto(sessionUrl)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await setTheme(page, 'light')

    // Start as Restricted Reviewer -> confirm card visible with 2 of 4
    const card = page.getByRole('region', { name: 'Directory & Identity Health', exact: true })
    await expect(card).toContainText('2 of 4 SAP identities matched to the Employee Directory.')

    // Switch account to Viewer -> reload triggers auth refresh & cache clear; card disappears with zero empty grid slot
    server.switchAccount(VIEWER)
    await page.reload()
    await expect(page.getByRole('region', { name: 'Access Landscape', exact: true })).toBeVisible()
    await expect(card).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Data Sources & Configuration', exact: true })).toHaveCount(0)
    expect(server.forbiddenRequests).toEqual([])

    // Verify no unused grid gap: Role Distribution packs directly beside Access Landscape on row 1
    const landscapeBox = (await page.getByRole('region', { name: 'Access Landscape', exact: true }).boundingBox())!
    const rolesBox = (await page.getByRole('region', { name: 'Role Distribution', exact: true }).boundingBox())!
    expect(Math.abs(landscapeBox.y - rolesBox.y)).toBeLessThan(2)
    expect(rolesBox.x).toBeGreaterThan(landscapeBox.x)

    await capture(page, 'r6-01-dashboard-viewer-light')
    await setTheme(page, 'dark')
    await capture(page, 'r6-01-dashboard-viewer-dark')

    // Switch account to Administrator -> fresh unrestricted statistics load without stale Reviewer numbers
    server.switchAccount(ADMIN)
    await page.reload()
    await expect(card).toContainText('5 of 10 SAP identities matched to the Employee Directory.')
    await expect(page.getByRole('region', { name: 'Data Sources & Configuration', exact: true })).toBeVisible()
  })
})
