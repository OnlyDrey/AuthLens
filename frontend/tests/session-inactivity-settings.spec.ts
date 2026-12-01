import { test, expect, type Page } from '@playwright/test'
import { cleanup, seedGovernance } from './sod-fixture'

// SEC-01: Administrator-configurable Session Management under Settings -> Security & Governance -> User Management.
// Accounts endpoints are mocked in the disposable Desktop browser host; backend policy enforcement, live expiry,
// passive polling rules, restart persistence and audit logging are verified in AccountsTests and ConfigurationTests.
const ADMIN = {
  id: 'admin-1',
  username: 'admin',
  display_name: 'Administrator',
  role: 'administrator',
  permissions: ['read', 'export', 'profile', 'review', 'approve', 'admin', 'accounts'],
  enabled: true,
  revision: 1,
  last_login: null,
  theme: null,
}

const REVIEWER = {
  id: 'rev-1',
  username: 'reviewer',
  display_name: 'Reviewer',
  role: 'reviewer',
  permissions: ['read', 'export', 'profile', 'review', 'approve'],
  enabled: true,
  revision: 1,
  last_login: null,
  theme: null,
}

async function mockAccountsMode(page: Page, user: typeof ADMIN | typeof REVIEWER) {
  let sessionReads = 0
  await page.route('**/api/auth/state', route => route.fulfill({ json: { provider: 'local-sessions', setup_required: false } }))
  await page.route('**/api/auth/me', route => route.fulfill({ json: user }))
  await page.route('**/api/auth/users', route => route.fulfill({ json: { items: [ADMIN, REVIEWER] } }))
  await page.route('**/api/auth/audit', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/auth/migration', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/auth/session', route => {
    sessionReads++
    return route.fulfill({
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
    })
  })
  return { getSessionReads: () => sessionReads }
}

test('SEC-01: administrator configures inactivity timeout, retains duration when disabled, sees warning, and persists via Apply settings', async ({ page, request }) => {
  const directory = await seedGovernance(request, 'static')
  try {
    const tracker = await mockAccountsMode(page, ADMIN)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#session=browser-test-session')
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await page.getByRole('tab', { name: 'Users & Security', exact: true }).click()
    await page.getByRole('tab', { name: 'Session Management', exact: true }).click()

    const section = page.getByRole('region', { name: 'Session Management', exact: true })
    await expect(section).toBeVisible()

    const toggle = section.getByRole('switch', { name: 'Enable inactivity timeout', exact: true })
    const duration = section.getByLabel('Inactivity timeout duration', { exact: true })
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await expect(duration).toBeEnabled()
    await expect(duration).toHaveValue('30')

    // All 8 supported durations are available.
    await expect(duration.locator('option')).toHaveText([
      '5 minutes',
      '15 minutes',
      '30 minutes',
      '1 hour',
      '2 hours',
      '4 hours',
      '8 hours',
      '24 hours',
    ])

    // Change duration to 2 hours, then disable: selector disables, retains 2 hours, shows security warning.
    await duration.selectOption('120')
    await expect(duration).toHaveValue('120')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await expect(duration).toBeDisabled()
    await expect(duration).toHaveValue('120')
    await expect(section.getByRole('region', { name: 'Inactivity timeout disabled' }).or(section.getByText(/Automatic sign-out due to inactivity is disabled/))).toBeVisible()

    // Toggling back on re-enables selector and retains 2 hours, clearing warning.
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await expect(duration).toBeEnabled()
    await expect(duration).toHaveValue('120')
    await expect(section.getByText(/Automatic sign-out due to inactivity is disabled/)).toHaveCount(0)

    // Disable again and save via standard Apply settings workflow.
    await toggle.click()
    const beforeReads = tracker.getSessionReads()
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click()
    // BUG-08 / BUG-09: exactly one success notification, Settings remains open on the same tab.
    await expect(page.getByText('Settings saved successfully.')).toHaveCount(1)
    await expect(page.getByRole('region', { name: 'AuthLens settings', exact: true })).toBeVisible()
    await expect(section).toBeVisible()
    await expect(page.getByRole('button', { name: 'Apply settings', exact: true })).toBeDisabled()
    await expect.poll(() => tracker.getSessionReads()).toBeGreaterThan(beforeReads)

    // Reload and verify persisted settings hydrate into Session Management.
    await page.reload()
    await page.getByRole('button', { name: 'Open settings', exact: true }).click()
    await page.getByRole('tab', { name: 'Users & Security', exact: true }).click()
    await page.getByRole('tab', { name: 'Session Management', exact: true }).click()
    await expect(section.getByRole('switch', { name: 'Enable inactivity timeout', exact: true })).toHaveAttribute('aria-checked', 'false')
    await expect(section.getByLabel('Inactivity timeout duration', { exact: true })).toBeDisabled()
    await expect(section.getByLabel('Inactivity timeout duration', { exact: true })).toHaveValue('120')
  } finally {
    await cleanup(request, directory)
  }
})

test('SEC-01: non-administrator does not see User Management or Session Management in Settings', async ({ page, request }) => {
  const directory = await seedGovernance(request, 'static')
  try {
    await mockAccountsMode(page, REVIEWER)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#session=browser-test-session')
    await expect(page.getByRole('button', { name: 'Open settings', exact: true })).toHaveCount(0)
  } finally {
    await cleanup(request, directory)
  }
})
