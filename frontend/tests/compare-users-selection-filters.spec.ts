import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { goTo, headers, postConfiguration, seedSources, type SeededSources } from './support'

/** CMP-01 Compare Users selection filters: SAP user group, Functional Group and Manager on one responsive row above User A / User B. */
const NL = String.fromCharCode(10)
const rolesCsv = [
  'FUNCTION_KEY,ROLE_BASE,ROLE_TEXT,CHILD_BASE,CHILD_TEXT,PARENT_ROLE,EFFECTIVE_ROLE',
  'FI,ZC:FI:SHARED,Shared Finance Role,ZS:FI:S,S,ZC:FI:SHARED,ZS:FI:S',
  'FI,ZC:FI:ONLY_A,User A Finance Role,ZS:FI:A,A,ZC:FI:ONLY_A,ZS:FI:A',
  'MM,ZC:MM:ONLY_B,User B Procurement Role,ZS:MM:B,B,ZC:MM:ONLY_B,ZS:MM:B',
  'MM,ZC:MM:OPS,Operations Role,ZS:MM:O,O,ZC:MM:OPS,ZS:MM:O',
  '',
].join(NL)

const roleTcodesCsv = [
  'EFFECTIVE_ROLE,TCODE,TTEXT',
  'ZS:FI:S,FB03,Display Document',
  'ZS:FI:A,FB60,Enter Invoice',
  'ZS:MM:B,ME23N,Display PO',
  'ZS:MM:O,MIGO,Goods Movement',
  '',
].join(NL)

const usersCsv = [
  'USERNAME,FIRST_NAME,LAST_NAME,EMAIL,USER_GROUP,ROLE_NAME,ROLE_VALID_FROM,ROLE_VALID_TO',
  'CMP_U1,Anna,Berg,u1@example.test,FIN,ZC:FI:SHARED,20200101,99991231',
  'CMP_U1,Anna,Berg,u1@example.test,FIN,ZC:FI:ONLY_A,20200101,99991231',
  'CMP_U2,Bjarne,Dahl,u2@example.test,FIN,ZC:FI:SHARED,20200101,99991231',
  'CMP_U2,Bjarne,Dahl,u2@example.test,FIN,ZC:MM:ONLY_B,20200101,99991231',
  'CMP_U3,Celine,Eide,u3@example.test,OPS,ZC:MM:OPS,20200101,99991231',
  'CMP_U4,David,Foss,u4@example.test,OPS,ZC:MM:OPS,20200101,99991231',
  '',
].join(NL)

const employeeColumns = 'Site;Name;SamAccountName;UserPrincipalName;Mail;Department;Title;Enabled;DistinguishedName;ManagerDN;ManagerName;ManagerSamAccountName;ManagerMail;ManagerDepartment;ManagerTitle;ManagerLookupStatus'
const employeesCsv = [
  employeeColumns,
  'Oslo;Anna Berg;cmp_u1;u1@example.test;u1@example.test;Finance;Controller;true;CN=U1,OU=Staff;CN=M1,OU=Mgr;Alice Manager;alice_mgr;alice.mgr@example.test;Finance;Director;Resolved',
  'Oslo;Bjarne Dahl;cmp_u2;u2@example.test;u2@example.test;Finance;Analyst;true;CN=U2,OU=Staff;CN=M2,OU=Mgr;Bob Manager;bob_mgr;bob.mgr@example.test;Operations;Lead;Resolved',
  'Bergen;Celine Eide;cmp_u3;u3@example.test;u3@example.test;Operations;Planner;true;CN=U3,OU=Staff;CN=M1,OU=Mgr;Alice Manager;alice_mgr;alice.mgr@example.test;Finance;Director;Resolved',
  'Bergen;David Foss;cmp_u4;u4@example.test;u4@example.test;Operations;Coordinator;true;CN=U4,OU=Staff;CN=M2,OU=Mgr;Bob Manager;bob_mgr;bob.mgr@example.test;Operations;Lead;Resolved',
  '',
].join(NL)

let seeded: SeededSources
let groupFin = '', groupOps = ''
const createdGroupIds: string[] = []

async function seedDirectoryAndGroups(request: APIRequestContext) {
  let settings = (await (await request.get('/api/configuration', { headers })).json()).settings
  const upload = await request.post('/api/server/uploads/employees/activate', {
    headers,
    multipart: { file: { name: 'cmp01-employees.csv', mimeType: 'text/csv', buffer: Buffer.from(employeesCsv) }, revision: String(settings.revision) },
  })
  expect(upload.ok()).toBe(true)
  settings = (await (await request.get('/api/configuration', { headers })).json()).settings
  settings.features.employee_directory = true
  expect((await postConfiguration(request, settings)).ok()).toBe(true)

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  groupFin = `CMP Finance ${suffix}`
  groupOps = `CMP Operations ${suffix}`
  for (const [name, members] of [[groupFin, ['CMP_U1', 'CMP_U3']], [groupOps, ['CMP_U2', 'CMP_U4']]] as const) {
    const created = await request.post('/api/functional-groups', { headers, data: { name, description: 'CMP-01 synthetic group' } })
    expect(created.ok()).toBe(true)
    const id = (await created.json()).id as string
    createdGroupIds.push(id)
    for (const username of members) {
      const current = await (await request.get(`/api/functional-groups/users/${username}`, { headers })).json()
      expect((await request.post('/api/functional-groups/memberships', { headers, data: { username, group_id: id, expected_revision: current.classification.revision } })).ok()).toBe(true)
    }
  }
}

test.beforeEach(async ({ request }) => {
  createdGroupIds.length = 0
  seeded = await seedSources(request, { roles: rolesCsv, role_tcodes: roleTcodesCsv, users: usersCsv })
  await seedDirectoryAndGroups(request)
})

test.afterEach(async ({ request }) => {
  for (const id of createdGroupIds) {
    const list = await (await request.get('/api/functional-groups', { headers })).json()
    const match = (list.items || []).find((item: { id: string; revision: number }) => item.id === id)
    if (match) await request.delete(`/api/functional-groups/${id}?expected_revision=${match.revision}`, { headers })
  }
  await seeded.cleanup()
})

async function pickOption(scope: Page | ReturnType<Page['getByRole']>, page: Page, label: string, value: string) {
  const box = scope.getByRole('combobox', { name: label, exact: true })
  await box.click()
  await box.fill(value)
  await page.getByRole('option').filter({ hasText: value }).first().click()
  await box.press('Escape')
}

const selectionBar = (page: Page) => page.getByRole('group', { name: 'User selection filters', exact: true })

async function selectorUsernames(page: Page, side: 'User A' | 'User B') {
  const input = page.getByRole('combobox', { name: side, exact: true })
  await input.click()
  const listbox = page.getByRole('listbox', { name: `${side} options`, exact: true })
  await expect(listbox).toBeVisible()
  const texts = await listbox.getByRole('option').allTextContents()
  await page.keyboard.press('Escape')
  return texts.filter(t => t !== 'Choose user').map(t => t.split('·')[0].trim()).sort()
}

async function selectUser(page: Page, side: 'User A' | 'User B', username: string) {
  const input = page.getByRole('combobox', { name: side, exact: true })
  await input.click()
  const listbox = page.getByRole('listbox', { name: `${side} options`, exact: true })
  await listbox.getByRole('option').filter({ hasText: username }).first().click()
}

for (const width of [375, 800, 1024, 1280, 1600]) for (const theme of ['light', 'dark'] as const)
  test(`CMP-01 selection filter order, responsive geometry and single explanatory note at ${width} ${theme}`, { tag: '@visual' }, async ({ page, request }) => {
    expect((await request.post('/api/configuration/theme', { headers, data: { theme } })).ok()).toBeTruthy()
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/#session=browser-test-session'); await goTo(page, 'Compare Users')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const bar = selectionBar(page)
    await expect(bar).toBeVisible()
    // Exact order: SAP user group, Functional Group, Manager
    const labels = await bar.locator('label.ui-field > span.ui-field-label, .ui-field > label, .ui-field-label').allTextContents()
    expect(labels.map(t => t.trim())).toEqual(['SAP user group', 'Functional Group', 'Manager'])
    // Separate from the comparison-result filter sidebar
    const sidebar = page.getByRole('complementary', { name: 'Filters', exact: true })
    if (width >= 1024) {
      await expect(sidebar.getByRole('combobox', { name: 'SAP user group', exact: true })).toHaveCount(0)
      await expect(sidebar.getByRole('combobox', { name: 'Functional Group', exact: true })).toHaveCount(0)
      await expect(sidebar.getByRole('combobox', { name: 'Manager', exact: true })).toHaveCount(0)
    }
    // Single explanatory text beneath the complete filter row
    await expect(bar.locator('p.ui-description')).toHaveCount(1)
    // Geometry measured atomically in one synchronous frame (no layout-shift race between sequential boundingBox calls)
    await expect(bar.getByRole('combobox', { name: 'Manager', exact: true })).toHaveAttribute('placeholder', 'All managers')
    const geometry = await page.evaluate(() => {
      const group = document.querySelector<HTMLElement>('[role="group"][aria-label="User selection filters"]')!
      const rect = (el: Element) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height } }
      const box = (name: string) => rect(group.querySelector(`[role="combobox"][aria-label="${name}"]`)!)
      return {
        bar: rect(group),
        gBox: box('SAP user group'),
        fgBox: box('Functional Group'),
        mBox: box('Manager'),
        userABox: rect(document.querySelector('[role="combobox"][aria-label="User A"]')!),
        userBBox: rect(document.querySelector('[role="combobox"][aria-label="User B"]')!),
        pageOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      }
    })
    const { bar: barBox, gBox, fgBox, mBox, userABox, userBBox } = geometry
    if (width >= 1024) {
      expect(Math.abs(gBox.y - fgBox.y)).toBeLessThanOrEqual(2)
      expect(Math.abs(fgBox.y - mBox.y)).toBeLessThanOrEqual(2)
      expect(Math.abs(gBox.width - fgBox.width)).toBeLessThanOrEqual(2)
      expect(Math.abs(fgBox.width - mBox.width)).toBeLessThanOrEqual(2)
    } else if (width === 375) {
      expect(fgBox.y).toBeGreaterThan(gBox.y + gBox.height - 1)
      expect(mBox.y).toBeGreaterThan(fgBox.y + fgBox.height - 1)
    }
    expect(userABox.y).toBeGreaterThan(barBox.y + barBox.height - 2)
    expect(userBBox.y).toBeGreaterThan(barBox.y + barBox.height - 2)
    expect(geometry.pageOverflow).toBe(false)
  })

test('CMP-01 individual, combined AND, empty population and clearing filters apply consistently to User A and User B', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#session=browser-test-session'); await goTo(page, 'Compare Users')
  const bar = selectionBar(page)
  const bothSides = async (expected: string[]) => {
    await expect.poll(() => selectorUsernames(page, 'User A')).toEqual(expected)
    await expect.poll(() => selectorUsernames(page, 'User B')).toEqual(expected)
  }
  await bothSides(['CMP_U1', 'CMP_U2', 'CMP_U3', 'CMP_U4'])

  // 1. Individual SAP user group filter
  await pickOption(bar, page, 'SAP user group', 'FIN')
  await bothSides(['CMP_U1', 'CMP_U2'])

  // 2. Combined AND: SAP user group (FIN) AND Functional Group (groupFin = U1, U3) -> U1 only
  await pickOption(bar, page, 'Functional Group', groupFin)
  await bothSides(['CMP_U1'])

  // 3. Cascading options (USR-02): under FIN AND groupFin (CMP_U1 only), Manager cascades to Alice Manager and excludes Bob Manager
  const managerBox = bar.getByRole('combobox', { name: 'Manager', exact: true })
  await managerBox.click()
  await expect(page.getByRole('option').filter({ hasText: 'Alice Manager' })).toHaveCount(1)
  await expect(page.getByRole('option').filter({ hasText: 'Bob Manager' })).toHaveCount(0)
  await managerBox.press('Escape')

  // 4. Clear selection filters restores full population
  await bar.getByRole('button', { name: 'Clear selection filters', exact: true }).click()
  await expect(bar.getByRole('button', { name: 'Clear selection filters', exact: true })).toHaveCount(0)
  await bothSides(['CMP_U1', 'CMP_U2', 'CMP_U3', 'CMP_U4'])

  // 5. Individual Functional Group filter
  await pickOption(bar, page, 'Functional Group', groupOps)
  await bothSides(['CMP_U2', 'CMP_U4'])
  await bar.getByRole('button', { name: 'Clear selection filters', exact: true }).click()

  // 6. Individual Manager filter
  await pickOption(bar, page, 'Manager', 'Alice Manager')
  await bothSides(['CMP_U1', 'CMP_U3'])
})

test('CMP-01 selection filters preserve explicitly selected accounts, comparison results and CSV export scope', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#session=browser-test-session'); await goTo(page, 'Compare Users')
  const bar = selectionBar(page)
  await selectUser(page, 'User A', 'CMP_U1')
  await selectUser(page, 'User B', 'CMP_U2')

  const table = page.getByRole('table', { name: 'User comparison evidence', exact: true })
  await expect(table).toContainText('ZC:FI:SHARED')
  await expect(table).toContainText('ZC:FI:ONLY_A')
  await expect(table).toContainText('ZC:MM:ONLY_B')

  const comparisonRequests: string[] = []
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname.startsWith('/api/user-comparison')) comparisonRequests.push(url.search)
  })

  // Baseline CSV export before applying selection filters
  const beforeDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export comparison CSV', exact: true }).click()
  const beforeCsv = readFileSync((await (await beforeDownload).path())!, 'utf8')

  // Filter selection population to OPS only — excludes BOTH selected FIN accounts (CMP_U1 and CMP_U2)
  await pickOption(bar, page, 'SAP user group', 'OPS')
  await expect.poll(() => selectorUsernames(page, 'User A')).toEqual(['CMP_U3', 'CMP_U4'])

  // Explicitly selected accounts stay selected, visible and identifiable with full details
  await expect(page.getByRole('combobox', { name: 'User A', exact: true })).toHaveValue(/CMP_U1 · Anna Berg/)
  await expect(page.getByRole('combobox', { name: 'User B', exact: true })).toHaveValue(/CMP_U2 · Bjarne Dahl/)
  await expect(page.getByRole('button', { name: 'Open User A', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open User B', exact: true })).toBeVisible()

  // Complete comparison results remain intact and no selection filter parameters reach /api/user-comparison
  await expect(table).toContainText('ZC:FI:SHARED')
  await expect(table).toContainText('ZC:FI:ONLY_A')
  await expect(table).toContainText('ZC:MM:ONLY_B')

  // CSV export remains identical
  const afterDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export comparison CSV', exact: true }).click()
  const afterCsv = readFileSync((await (await afterDownload).path())!, 'utf8')
  expect(afterCsv).toEqual(beforeCsv)
  for (const query of comparisonRequests) {
    expect(query).not.toContain('groups=')
    expect(query).not.toContain('functional_groups=')
    expect(query).not.toContain('managers=')
  }

  // Clearing selection filters keeps User A and User B and their comparison intact
  await bar.getByRole('button', { name: 'Clear selection filters', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'User A', exact: true })).toHaveValue(/CMP_U1 · Anna Berg/)
  await expect(page.getByRole('combobox', { name: 'User B', exact: true })).toHaveValue(/CMP_U2 · Bjarne Dahl/)
})

test('CMP-01 missing manager mappings degrade gracefully without duplicating notes', async ({ page, request }) => {
  const current = (await (await request.get('/api/configuration', { headers })).json()).settings
  current.features.employee_directory = false
  expect((await postConfiguration(request, current)).ok()).toBe(true)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#session=browser-test-session'); await goTo(page, 'Compare Users')
  const bar = selectionBar(page)
  await expect(bar.getByRole('combobox', { name: 'Manager', exact: true })).toHaveAttribute('placeholder', 'No manager mappings available')
  await expect(bar.locator('p.ui-description')).toHaveCount(1)
  await pickOption(bar, page, 'SAP user group', 'FIN')
  await expect.poll(() => selectorUsernames(page, 'User A')).toEqual(['CMP_U1', 'CMP_U2'])
})
