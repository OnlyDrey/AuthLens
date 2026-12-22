import { expect, test, type Page } from '@playwright/test'
import { goTo, seedSources, type SeededSources } from './support'
import { DEFAULT_THEME_ONLY } from './matrix'

const long = 'ZC:VERY_LONG_USERNAME_WITHOUT_ANY_BREAK_OPPORTUNITY_FOR_THE_GRID_TO_HANDLE_0123456789'
const roles = `FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE
MM,ZC:MM:A,Role A,ZS:A,,,ZS:A
`
const role_tcodes = `EFFECTIVE_ROLE,TCODE,TTEXT
ZS:A,MIGO,
`
const users = `USERNAME,ROLE_NAME,USER_GROUP,ROLE_VALID_FROM,ROLE_VALID_TO\nPROFILE_ONE,ZC:MM:A,GROUP_${'X'.repeat(60)},20200101,99991231\n`
let sources: SeededSources
test.beforeEach(async ({ request }) => { sources = await seedSources(request, { roles, role_tcodes, users }) })
test.afterEach(async () => { await sources.cleanup() })
void long

async function open(page: Page, width: number, theme = 'light') {
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/#session=browser-test-session')
  await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme)
  await goTo(page, 'Users')
  await page.getByRole('link', { name: 'PROFILE_ONE', exact: true }).click()
  return page.getByRole('region', { name: 'User profile', exact: true })
}

for (const theme of DEFAULT_THEME_ONLY) test(`desktop profile layout ${theme}`, async ({ page }) => {
  const profile = await open(page, 1280, theme)
  const groupRegion = page.getByRole('region', { name: 'Functional Group', exact: true })
  const [identity, account, org, group] = await Promise.all([
    profile.getByRole('region', { name: 'SAP Identity', exact: true }).boundingBox(),
    profile.getByRole('region', { name: 'Account Status', exact: true }).boundingBox(),
    profile.getByRole('region', { name: 'Organization', exact: true }).boundingBox(),
    groupRegion.boundingBox(),
  ])
  // three equal columns on one row inside the primary profile card; Functional Group is a separate sibling card below
  expect(Math.abs(identity!.width - account!.width)).toBeLessThan(2); expect(Math.abs(account!.width - org!.width)).toBeLessThan(2)
  expect(Math.abs(identity!.y - org!.y)).toBeLessThan(2)
  await expect(profile.getByRole('region', { name: 'Functional Group', exact: true })).toHaveCount(0)
  const box = (await profile.boundingBox())!
  expect(group!.y).toBeGreaterThan(box.y + box.height - 2)
  // Directory match only in the header, not in SAP Identity
  await expect(profile.getByRole('button', { name: /Directory matching details/ })).toHaveCount(1)
  await expect(profile.getByRole('region', { name: 'SAP Identity', exact: true }).getByRole('button', { name: /Directory matching details/ })).toHaveCount(0)
  // fields preserved
  for (const f of ['SAP username', 'SAP user group', 'User type']) await expect(profile.getByRole('region', { name: 'SAP Identity', exact: true }).getByText(f, { exact: true })).toBeVisible()
  for (const f of ['Valid from', 'Valid until', 'SAP account', 'Lock status', 'AD account']) await expect(profile.getByRole('region', { name: 'Account Status', exact: true }).getByText(f, { exact: true })).toBeVisible()
  const button = group && groupRegion.getByRole('button', { name: 'Assign group' })
  await expect(button!.locator('svg.lucide-users-round')).toHaveCount(1)
  await groupRegion.getByRole('button', { name: 'About Functional Groups' }).click()
  await expect(page.getByText(/Business classification maintained in AuthLens/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

for (const width of [375, 800]) test(`profile stacks without overflow at ${width}px`, { tag: '@visual' }, async ({ page }) => {
  const profile = await open(page, width)
  const identity = (await profile.getByRole('region', { name: 'SAP Identity', exact: true }).boundingBox())!
  const account = (await profile.getByRole('region', { name: 'Account Status', exact: true }).boundingBox())!
  const group = (await page.getByRole('region', { name: 'Functional Group', exact: true }).boundingBox())!
  if (width < 640) expect(account.y).toBeGreaterThan(identity.y + identity.height - 2)
  expect(group.y).toBeGreaterThan(account.y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  const pbox = (await profile.boundingBox())!
  expect(pbox.x + pbox.width).toBeLessThanOrEqual(width + 1)
})
