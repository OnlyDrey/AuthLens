import { test, expect } from '@playwright/test'
import path from 'node:path'
import { headers, selectSettingsSection } from './support'
test.beforeEach(async({request})=>{expect((await request.post('/api/configuration/reset',{headers})).ok()).toBeTruthy()})
const settings=(page:import('@playwright/test').Page)=>page.getByRole('region',{name:'AuthLens settings',exact:true})

test('full-window navigation preserves draft and main analysis state and warns before discard',async({page,request})=>{
 await request.post('/api/settings',{headers,data:{data_csv_path:path.resolve('tests/fixtures/role-catalogue-minimal.csv')}})
 await page.goto('/#session=browser-test-session')
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Role Lookup',exact:true}).click()
 await page.getByRole('article').first().getByRole('button',{name:'Add to comparison',exact:true}).click()
 await page.getByRole('button',{name:'Open settings'}).click()
 const sidebar=page.getByRole('tablist',{name:'Settings sections',exact:true})
 await sidebar.getByRole('tab',{name:'Organization',exact:true}).click()
 await page.getByLabel('Organization name',{exact:true}).fill('Synthetic unsaved organization')
 await sidebar.getByRole('tab',{name:'Appearance & Branding',exact:true}).click()
 await sidebar.getByRole('tab',{name:'Organization',exact:true}).click()
 await expect(page.getByLabel('Organization name',{exact:true})).toHaveValue('Synthetic unsaved organization')
 page.once('dialog',dialog=>void dialog.dismiss())
 await page.getByRole('button',{name:'Back to AuthLens'}).click()
 await expect(settings(page)).toBeVisible()
 page.once('dialog',dialog=>void dialog.accept())
 await page.getByRole('button',{name:'Back to AuthLens'}).click()
 await expect(settings(page)).toBeHidden()
 await expect(page.getByRole('button',{name:'Remove from comparison',exact:true})).toHaveCount(1)
 await page.getByRole('button',{name:'Open settings'}).click()
 await expect(page.getByLabel('Organization name',{exact:true})).toHaveValue('Example Inc.')
 await sidebar.getByRole('tab',{name:'Organization',exact:true}).focus()
 await page.keyboard.press('ArrowDown')
 await expect(sidebar.getByRole('tab',{name:'Appearance & Branding',exact:true})).toBeFocused()
 await expect(sidebar.getByRole('tab',{name:'Appearance & Branding',exact:true})).toHaveAttribute('aria-selected','true')
})

test('theme preview, accessible validation, custom preset persistence, system appearance and cancel',{ tag: '@a11y' }, async({page,request})=>{
 await page.emulateMedia({colorScheme:'dark'})
 await page.goto('/#session=browser-test-session')
 await page.getByRole('tab',{name:'Appearance & Branding'}).click()
 const primary=page.getByLabel('Primary color',{exact:true})
 const original=await page.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--primary'))
 await primary.fill('#123456')
 await expect(page.getByRole('region',{name:'AuthLens settings'})).toContainText('Unsaved changes')
 expect(await page.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--primary'))).toBe(original)
 await page.getByLabel('Primary text color',{exact:true}).fill('#111827')
 await expect(page.getByText(/needs at least 4.5:1 contrast/).first()).toBeVisible()
 await expect(page.getByRole('button',{name:'Apply settings',exact:true})).toBeDisabled()
 await page.getByLabel('Primary text color',{exact:true}).fill('invalid')
 await expect(page.getByLabel('Primary text color',{exact:true})).toHaveAttribute('aria-invalid','true')
 await page.getByRole('button',{name:'Reset Primary text color',exact:true}).click()
 await page.getByLabel('Custom preset name',{exact:true}).fill('Synthetic theme')
 await page.getByRole('button',{name:'Save custom preset',exact:true}).click()
 await page.getByRole('button',{name:'Apply settings',exact:true}).click();await expect(page.getByRole('status').filter({ hasText: 'Settings saved successfully.' })).toBeVisible()
 await expect(page.locator('html')).toHaveCSS('--primary','#123456')
 await page.reload()
 await page.getByRole('tab',{name:'Appearance & Branding'}).click()
 await expect(primary).toHaveValue('#123456')
 await expect(page.getByRole('button',{name:'Synthetic theme',exact:true})).toBeVisible()
 const config=await (await request.post('/api/configuration/export',{headers})).json()
 expect(config.settings.theme_colors.dark.primary).toBe('#123456')
 expect(config.settings.theme_colors.custom_presets[0].name).toBe('Synthetic theme')
 await page.getByRole('button',{name:'Light',exact:true}).click()
 page.once('dialog',dialog=>void dialog.accept())
 await page.getByRole('button',{name:'Cancel',exact:true}).click()
 await expect(page.locator('html')).toHaveClass(/dark/)
 await page.getByRole('button',{name:'Open settings'}).click()
 await page.getByRole('tab',{name:'Appearance & Branding'}).click()
 await page.getByRole('combobox',{name:'Application default theme',exact:true}).selectOption('system') // renamed in 0817d57 (personal themes)
 await page.getByRole('button',{name:'Apply settings',exact:true}).click()
 await page.emulateMedia({colorScheme:'light'})
 await expect(page.locator('html')).not.toHaveClass(/dark/)
 await page.emulateMedia({colorScheme:'dark'})
 await expect(page.locator('html')).toHaveClass(/dark/)
})

test('empty organization fallback, icon search and keyboard selection', { tag: '@a11y' }, async ({ page }) => {
 await page.goto('/#session=browser-test-session')
 await selectSettingsSection(page,'Organization')
 await page.getByLabel('Organization name',{exact:true}).fill('')
 await page.getByRole('button',{name:'Apply settings',exact:true}).click()
 await expect(page.getByText('Settings saved successfully.')).toHaveCount(1)
 await expect(settings(page)).toBeVisible()
 await expect(page.getByRole('button',{name:'Apply settings',exact:true})).toBeDisabled()
 await expect(page.getByRole('banner').getByText('AuthLens',{exact:true})).toBeVisible()
 await selectSettingsSection(page,'SAP Modules')
 await page.getByRole('button',{name:'Edit FI — Financial Accounting',exact:true}).click()
 await page.getByLabel('Find an icon',{exact:true}).fill('layer')
 await page.getByRole('group',{name:'FI icon choices'}).getByRole('button',{name:'Layers',exact:true}).focus()
 await page.keyboard.press('Enter')
 await expect(page.getByRole('button',{name:'Layers',exact:true})).toHaveAttribute('aria-pressed','true')
})

// Isolate each visual case: six viewports/themes shared one 30-second budget before.
// Keep the same timeout, assertions and screenshots without retries or arbitrary sleeps.
for (const theme of ['AuthLens Default', 'Light']) {
 for (const [width, height] of [[1280,720], [1366,768], [1920,1080]]) {
  test(`responsive settings: ${theme}, ${width}x${height}`, async ({ page }, testInfo) => {
   await page.setViewportSize({ width, height })
   await page.goto('/#session=browser-test-session')
   await page.getByRole('tab',{name:'Appearance & Branding'}).click()
   await page.getByRole('button',{name:theme,exact:true}).click()
   const apply = page.getByRole('button',{name:'Apply settings',exact:true})
   if (theme === 'Light') {
    await expect(apply).toBeEnabled()
    await apply.click()
    await expect(page.getByText('Settings saved successfully.')).toHaveCount(1)
    await expect(page.getByText('All changes saved')).toBeVisible()
    await expect(settings(page)).toBeVisible()
   } else {
    await expect(page.getByText('All changes saved')).toBeVisible()
   }
   await page.getByRole('button',{name:'Back to AuthLens',exact:true}).click()
   await expect(settings(page)).toBeHidden()
   await page.getByRole('button',{name:'Open settings'}).click()
   await expect(settings(page)).toBeVisible()
   const sidebar=page.getByRole('tablist',{name:'Settings sections',exact:true})
   for (const section of ['Organization','Appearance & Branding','Data & Integrations','Access Governance','System & Maintenance']) {
    await sidebar.getByRole('tab',{name:section,exact:true}).click()
    if (section === 'System & Maintenance') {
     await page.getByRole('tab', { name: 'Features', exact: true }).click()
    }
    if (section !== 'Access Governance') {
     const action = page.getByRole('button',{name:'Apply settings',exact:true})
     await expect(action).toBeInViewport()
     const bounds = await action.boundingBox()
     expect(bounds!.y).toBeGreaterThanOrEqual(0)
     expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(height)
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
    expect(await page.locator('.settings-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy()
   }
   await sidebar.getByRole('tab',{name:'Appearance & Branding',exact:true}).click()
   await page.screenshot({path:testInfo.outputPath(`settings-${theme.replace(/ /g,'-')}-${width}.png`)})
  })
 }
}

test('startup connection failure has actionable recovery and configuration notices dismiss once',async({page})=>{
 await page.route('**/api/configuration',route=>route.fulfill({status:500,json:{detail:'Settings storage could not be opened.'}}))
 await page.goto('/#session=browser-test-session')
 await expect(page.getByRole('heading',{name:'AuthLens could not load its configuration'})).toBeVisible()
 await expect(page.getByRole('button',{name:'Retry connection'})).toBeVisible()
 await page.unroute('**/api/configuration')
 await page.getByRole('button',{name:'Retry connection'}).click()
 await expect(settings(page)).toBeVisible()
 // A configuration poll from the page being reloaded can still be in flight when this handler runs; its response is disposed by the navigation, which must not fail the test.
 await page.route('**/api/configuration',async route=>{try{const response=await route.fetch();const data=await response.json();await route.fulfill({json:{...data,notice:'File settings migrated to schema 2; the original was backed up locally.'}})}catch{await route.abort().catch(()=>{})}})
 await page.reload()
 await expect(page.getByText(/File settings migrated to schema 2/)).toBeVisible()
 await page.getByRole('button',{name:'Dismiss configuration notice'}).click()
 await selectSettingsSection(page,'Organization')
 await expect(page.getByText(/File settings migrated to schema 2/)).toBeHidden()
 await page.reload()
 await expect(page.getByRole('button',{name:'Dismiss configuration notice'})).toBeHidden()
})

test('active role loading is explained and a subsequent CSV error opens source recovery',async({page,request})=>{
 await request.post('/api/settings',{headers,data:{data_csv_path:path.resolve('tests/fixtures/role-catalogue-minimal.csv')}})
 let phase='loading'
 await page.route('**/api/configuration',async route=>{const response=await route.fetch();const data=await response.json();await route.fulfill({json:{...data,loading:phase==='loading',error:phase==='error'?'Synthetic data read failed. Choose another file.':null}})})
 await page.goto('/#session=browser-test-session')
 await expect(page.getByRole('heading',{name:'Loading CSV data…'})).toBeVisible()
 await expect(page.getByRole('button',{name:'Review data source',exact:true})).toBeVisible()
 await page.getByRole('button',{name:'Review data source',exact:true}).click()
 await expect(settings(page)).toBeVisible()
 phase='error'
 await page.reload()
 await expect(settings(page)).toBeVisible()
 await expect(page.getByText('Synthetic data read failed. Choose another file.',{exact:true})).toBeVisible()
 await expect(page.getByLabel('Role Catalogue CSV location',{exact:true})).toBeVisible()
})


