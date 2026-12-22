import {test,expect} from '@playwright/test'
import { selectSettingsSection } from './support'
import {writeFileSync} from 'node:fs'
import path from 'node:path'
import {cellButton,cleanup,enableSod,headers,names,openSod,seedGovernance} from './sod-fixture'
import { layoutMatrix } from './matrix'
let directory:string
test.afterEach(async({request})=>{await cleanup(request,directory)})
const matrix=(second:string)=>`RISK,CRITICITY,RISK_TYPE,RISK_TEXT,ACTVT1,ACTVT2,ACTIVITY_SLOT,ACTIVITY,TCODE,TTEXT\nR1,H,S,Synthetic R1,A,B,ACTVT1,A,X1,Create\nR1,H,S,Synthetic R1,A,B,ACTVT2,B,${second},Approve\nR2,H,S,Synthetic R2,A,C,ACTVT1,A,X1,Create\nR2,H,S,Synthetic R2,A,C,ACTVT2,C,X3,Approve\n`

test('SoD-only refresh updates open findings without changing the SAP revision and the catalogue export lists risks',async({page,request})=>{
 directory=await seedGovernance(request,'dynamic')
 await page.goto('/#session=browser-test-session');await page.getByRole('button',{name:'Open settings',exact:true}).click();await selectSettingsSection(page, 'SoD Risk Configuration')
 const exported=await request.get('/api/sod/catalogue/export',{headers});expect(exported.ok()).toBeTruthy();const csv=await exported.text();expect(csv).toContain('EXPLANATION_NO');expect(csv).toContain('R1');expect(csv).toContain('R2')
 await openSod(page,'Access Explorer');const table=page.getByRole('table',{name:'User risk table',exact:true});await expect(table).toContainText('R1');await expect(table.getByRole('row').filter({hasText:names.a})).toHaveCount(2)
 const before=(await(await request.get('/api/configuration',{headers})).json()).data_revision
 writeFileSync(path.join(directory,'sod.csv'),matrix('X999'))
 await page.getByRole('button',{name:'Refresh role data from CSV',exact:true}).click();await expect(table.getByRole('row').filter({hasText:names.a})).toHaveCount(1);await expect(table.getByRole('row').filter({hasText:`${names.b}`})).toHaveCount(0)
 expect((await(await request.get('/api/configuration',{headers})).json()).data_revision).toBe(before)
})
for (const { theme, width } of layoutMatrix([375,800,1280,1600]))test(`SoD integration ${theme} ${width}`,{ tag: '@visual' }, async({page,request},info)=>{
 directory=await seedGovernance(request);await request.post('/api/configuration/theme',{headers,data:{theme}});await page.setViewportSize({width,height:950})
 const heading:Record<string,string>={Reviews:'Reviews','Review Periods':'Reviews',Reports:'Reports'} // NAV-3/NAV-4: the review pages and reports are their own modules
 for(const view of ['Overview','Risk Matrix','Activity Matrix','Access Explorer','Reviews','Review Periods','Reports']){await openSod(page,view);await expect(page.getByRole('heading',{name:heading[view]??'Segregation of Duties',level:1,exact:true})).toBeVisible();await page.screenshot({path:info.outputPath(`${view.replaceAll(' ','-')}-${theme}-${width}.png`)});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${view} must not overflow the page`).toBeTruthy()}
 await openSod(page,'Risk Matrix');await cellButton(page,names.a,'R1').click();await expect(page.getByRole('dialog',{name:`${names.a} · R1`})).toBeVisible();await page.screenshot({path:info.outputPath(`panel-${theme}-${width}.png`)});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
})

// Below 1024 px the main navigation is the navigation drawer (bb3bceb): with SoD on it offers the six approved destinations, none clipped
for(const width of [375,414])test(`main navigation drawer offers the six destinations without clipped labels at ${width}`,{ tag: '@visual' }, async({page,request})=>{
 await enableSod(request);await page.setViewportSize({width,height:800});await page.goto('/#session=browser-test-session')
 await page.getByRole('button',{name:'Open navigation',exact:true}).click();const drawer=page.getByRole('dialog',{name:'Navigation',exact:true});await expect(drawer).toBeVisible()
 for(const name of ['Dashboard','Role Lookup'])await expect(drawer.getByRole('link',{name,exact:true})).toBeVisible()
 await expect(drawer.locator('summary')).toHaveText(['Users','SoD','Reviews','Reports']) // modules with pages open their page list
 const fit=await drawer.evaluate((element)=>({scrolls:element.scrollWidth>element.clientWidth,clipped:[...element.querySelectorAll<HTMLElement>('a,summary,button')].filter((item)=>item.getClientRects().length>0&&item.scrollWidth>item.clientWidth).length}))
 expect(fit).toEqual({scrolls:false,clipped:0})
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
})
