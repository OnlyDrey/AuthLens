import {test,expect} from '@playwright/test'
import {cleanup,createPeriod,enableSod,openReviews,openSod,seedGovernance,uniqueName} from './sod-fixture'
import {mainNavigation} from './support'

let directory:string
test.beforeEach(async({request})=>{directory=await seedGovernance(request)})
test.afterEach(async({request})=>{await cleanup(request,directory)})

test('Reviews is a top-level workspace whose overview leads directly to the review workflows',async({page})=>{
 await page.goto('/#session=browser-test-session')
 await expect(mainNavigation(page).getByRole('link',{name:'Reviews',exact:true})).toHaveAttribute('href','#/reviews')
 await openReviews(page)
 await expect(page).toHaveURL(/#\/reviews$/)
 const views=page.getByRole('navigation',{name:'Review views',exact:true})
 await expect(views.getByRole('link')).toHaveText(['Overview','Work Queue','Position Changes','Account Review','Bulk Review','Remediation','Review Periods'])
 // WP37: an analytical dashboard replaces the navigation cards; the destinations stay in the Review views navigation.
 for(const name of ['Access Review Progress','Review Coverage','Requires Attention','Review Decision Details','Remediation','Review Periods'])await expect(page.getByRole('region',{name,exact:true})).toBeVisible()
 await expect(page.getByRole('region',{name:'Review workflows',exact:true})).toHaveCount(0)
 await expect(page.getByRole('region',{name:'Access Review Progress',exact:true})).toContainText('0 of 3 users have all review items covered')
 await expect(page.getByLabel('Account reviews',{exact:true})).toContainText('Account Review page filters do not apply here')
 // The analytical heatmap stays in SoD, so the queue entry point is not pushed below a large visualization.
 await expect(page.getByRole('region',{name:/heatmap/i})).toHaveCount(0)
 await page.getByRole('toolbar',{name:'Page actions',exact:true}).getByRole('button',{name:'Open Work Queue',exact:true}).click()
 await expect(page).toHaveURL(/#\/reviews\/queue$/)
 await expect(views.getByRole('link',{name:'Work Queue',exact:true})).toHaveAttribute('aria-current','page')
 await expect(page.getByRole('region',{name:'SoD review work queue',exact:true})).toBeVisible()
 // SoD keeps analysis pages only.
 await mainNavigation(page).getByRole('link',{name:'SoD',exact:true}).click()
 await expect(page.getByRole('navigation',{name:'SoD views',exact:true}).getByRole('link')).toHaveText(['Overview','Risk Matrix','Activity Matrix','Access Explorer'])
})

test('legacy SoD review routes redirect to the matching Reviews page',async({page})=>{
 await page.goto('/#session=browser-test-session')
 for(const [legacy,target,label] of [['#/sod/reviews','#/reviews/queue','Work Queue'],['#/sod/reviews/bulk','#/reviews/bulk','Bulk Review'],['#/sod/reviews/remediation','#/reviews/remediation','Remediation'],['#/sod/periods','#/reviews/periods','Review Periods']] as const){
  await page.goto('/'+legacy);await page.reload()
  await expect(page).toHaveURL(new RegExp(target.replace(/[/#]/g,'\\$&')+'$'))
  await expect(page.getByRole('navigation',{name:'Review views',exact:true}).getByRole('link',{name:label,exact:true})).toHaveAttribute('aria-current','page')
 }
 // NAV-1: SoD reports and the former Reviews "Reports and Evidence" page open Review Reports in the Reports module
 for(const legacy of ['#/sod/reports','#/reviews/reports']){
  await page.goto('/'+legacy);await page.reload()
  await expect(page).toHaveURL(/#\/reports$/)
  await expect(page.getByRole('navigation',{name:'Report views',exact:true}).getByRole('link',{name:'Reports',exact:true})).toHaveAttribute('aria-current','page')
 }
})

test('moving between SoD and Reviews keeps the selected review context',async({page,request})=>{
 const name=uniqueName('Synthetic context period'),id=await createPeriod(request,name)
 await openSod(page,'Risk Matrix')
 const context=page.getByRole('combobox',{name:'Review context',exact:true})
 await context.selectOption(id)
 await mainNavigation(page).getByRole('link',{name:'Reviews',exact:true}).click()
 await expect(page.getByRole('combobox',{name:'Review context',exact:true})).toHaveValue(id)
 await page.getByRole('navigation',{name:'Review views',exact:true}).getByRole('link',{name:'Work Queue',exact:true}).click()
 await expect(page.getByRole('combobox',{name:'Review context',exact:true})).toHaveValue(id)
 await page.goBack();await page.goBack()
 await expect(page.getByRole('navigation',{name:'SoD views',exact:true})).toBeVisible()
 await expect(page.getByRole('combobox',{name:'Review context',exact:true})).toHaveValue(id)
})

test('Reviews stays available with SoD turned off and leads to Account Review',async({page,request})=>{
 await enableSod(request,false)
 try{
  await page.goto('/#session=browser-test-session')
  await expect(mainNavigation(page).getByRole('link',{name:'SoD',exact:true})).toHaveCount(0)
  await mainNavigation(page).getByRole('link',{name:'Reviews',exact:true}).click()
  // NAV-3: Position Changes and Account Review do not depend on SoD; the SoD access-review pages are not offered
  await expect(page.getByRole('navigation',{name:'Review views',exact:true}).getByRole('link')).toHaveText(['Overview','Position Changes','Account Review'])
  await expect(page.getByRole('combobox',{name:'Review context',exact:true})).toHaveCount(0)
  await expect(page.getByLabel('SoD access reviews are turned off',{exact:true})).toBeVisible()
  const accounts=page.getByLabel('Account reviews',{exact:true})
  await expect(accounts.getByRole('region',{name:'Account review progress',exact:true}).getByText('SAP accounts',{exact:true})).toBeVisible()
  await expect(accounts).toContainText('Separate from SoD access reviews')
  // A bookmarked SoD review page explains itself instead of showing access-review data.
  await page.goto('/#/reviews/queue');await page.reload()
  await expect(page.getByLabel('SoD access reviews are turned off',{exact:true})).toBeVisible()
  await expect(page.getByRole('region',{name:'SoD review work queue',exact:true})).toHaveCount(0)
  await page.goto('/#/reviews');await page.reload()
  await page.getByLabel('Account reviews',{exact:true}).getByRole('link',{name:'Open Account Review',exact:true}).click()
  await expect(page).toHaveURL(/#\/reviews\/account-review$/)
 }finally{await enableSod(request)}
})

test('Access Explorer opens the Work Queue with shared filters and names the filters it does not carry',async({page})=>{
 await openSod(page,'Access Explorer')
 await page.getByRole('combobox',{name:'Risks per user'}).selectOption('true')
 await expect(page.getByTestId('work-queue-scope-note')).toHaveText('Not applied in the Work Queue: Risks per user')
 await page.getByRole('button',{name:'Open Work Queue',exact:true}).click()
 await expect(page).toHaveURL(/#\/reviews\/queue$/)
 await expect(page.getByRole('region',{name:'SoD review work queue',exact:true})).toBeVisible()
})
