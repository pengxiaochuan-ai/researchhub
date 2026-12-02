// Run explicitly against the existing development entry. Never submits a question.
import assert from'node:assert/strict';import{mkdirSync,writeFileSync}from'node:fs';
const modulePath=process.env.HUB_PLAYWRIGHT_MODULE??'playwright',pw=(await import(modulePath)).default;
const base='http://127.0.0.1:19501',out='docs/testing/evidence/article-reference-navigation-20261202/component';mkdirSync(out,{recursive:true});
const browser=await pw.chromium.launch({headless:true,...(process.env.HUB_BROWSER_BINARY?{executablePath:process.env.HUB_BROWSER_BINARY}:{})}),results=[];
try{for(const width of [1440,390])for(const role of ['researcher','admin']){
 const c=await browser.newContext({viewport:{width,height:900},recordVideo:{dir:out}}),page=await c.newPage(),errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));await c.route('**/*',route=>{const r=route.request(),u=new URL(r.url());if(u.origin!==base)return route.abort();if(u.pathname.startsWith('/api/')){requests.push({path:u.pathname,method:r.method()});return route.abort();}return route.continue();});
 try{
  await page.goto(base+'/scripts/fixtures/article-reference-navigation.html?role='+role);const buttons=page.getByRole('button',{name:'查看引用依据',exact:true});await buttons.first().waitFor();
  const before=await page.locator('.workspace').boundingBox();await buttons.first().scrollIntoViewIfNeeded();const chatBefore=await page.locator('.thread').evaluate(e=>e.scrollTop);
  await buttons.first().click();const rail=page.getByRole('complementary',{name:'本次参考资料'}),first=rail.locator('[data-evidence-fragment="fragment-3"]');
  await page.waitForFunction(()=>document.activeElement?.getAttribute('data-evidence-fragment')==='fragment-3');assert.equal(await rail.locator('details').getAttribute('open'),'');assert.equal(await first.getAttribute('data-referenced'),'true');assert((await first.textContent()).includes('甲包'));
  if(width>1050)assert.equal(await page.locator('.thread').evaluate(e=>e.scrollTop),chatBefore);
  const after=await page.locator('.workspace').boundingBox();assert.equal(after.width,before.width);assert.equal(after.height,before.height);
  await page.screenshot({path:out+'/width-'+width+'-'+role+'.png'});
  await rail.locator('summary').click();assert.equal(await rail.locator('details').getAttribute('open'),null);await buttons.first().click();await page.waitForFunction(()=>document.activeElement?.getAttribute('data-evidence-fragment')==='fragment-3');assert.equal(await rail.locator('details').getAttribute('open'),'');
  await buttons.nth(1).focus();await buttons.nth(1).press('Enter');await page.waitForFunction(()=>document.activeElement?.getAttribute('data-evidence-fragment')==='fragment-2');assert((await rail.textContent()).includes('乙包'));assert(!(await rail.textContent()).includes('甲包'));
  await page.evaluate(()=>window.articleReferenceHarness.setMode('paused'));await rail.waitFor({state:'detached'});await page.evaluate(()=>window.articleReferenceHarness.setMode('ready'));await buttons.first().waitFor();await buttons.first().click();await page.waitForFunction(()=>document.activeElement?.getAttribute('data-evidence-fragment')==='fragment-3');
  await page.evaluate(()=>window.articleReferenceHarness.setMode('restricted'));await rail.waitFor({state:'detached'});assert.equal(await buttons.count(),0);assert.equal(await page.locator('.article-fragment').count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));results.push({width,role,passed:true,noApiRequests:true});
 }finally{await c.close();}
}}finally{await browser.close();writeFileSync(out+'/result.json',JSON.stringify({results,modelsCalled:false},null,2)+'\n');}
console.log(JSON.stringify({passed:true,results}));
