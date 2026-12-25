import test from 'node:test';import assert from 'node:assert/strict';import{mkdirSync,writeFileSync}from'node:fs';
const pw=await import('/Users/mac/aisciencesys/app/node_modules/.pnpm/playwright@1.63.0/node_modules/playwright/index.js'),chromium=pw.chromium??pw.default.chromium,out='.tmp/inline-mapping-browser-'+Date.now();mkdirSync(out+'/video',{recursive:true});
test('real mapping hook supports choices, retained input, recovery and late-response isolation',async t=>{
 const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}),errors=[];
 async function open(){const context=await browser.newContext({viewport:{width:1440,height:1000},recordVideo:{dir:out+'/video'}}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:19501/scripts/fixtures/research-data-mapping-harness.html');await page.getByRole('combobox').waitFor();return{context,page};}
 try{
  await t.test('required choice is local; selected field and original key survive refresh; six widths retain readable controls',async()=>{
   const{context,page}=await open();try{await page.getByRole('button',{name:'核对字段',exact:true}).click();await page.getByRole('alert').filter({hasText:'必填字段'}).waitFor();assert.equal((await page.evaluate(()=>window.mappingHarness.calls.filter(c=>c[0]==='POST'))).length,1);await page.getByRole('combobox').selectOption('weight');await page.reload();await page.getByRole('combobox').waitFor();assert.equal(await page.getByRole('combobox').inputValue(),'weight');assert.equal((await page.evaluate(()=>window.mappingHarness.calls.filter(c=>c[0]==='POST'))).length,0);
    for(const width of[1440,1280,1024,768,390,320]){await page.setViewportSize({width,height:1000});const metrics=await page.getByRole('combobox').evaluate(e=>({font:getComputedStyle(e).fontSize,line:getComputedStyle(e.parentElement.querySelector('span')).lineHeight,height:e.getBoundingClientRect().height,page:document.documentElement.scrollWidth,width:innerWidth}));assert.equal(metrics.font,'14px');assert.equal(metrics.line,'22px');assert(metrics.height>=36);assert(metrics.page<=metrics.width);await page.screenshot({path:out+'/mapping-'+width+'.png'});}
    await page.getByRole('combobox').focus();await page.keyboard.press('Tab');await page.keyboard.press('Enter');await page.getByRole('button',{name:'确认导入',exact:true}).waitFor();await page.getByText('测量(g) → 测量 · weight（kg），按单位换算',{exact:true}).waitFor();assert.equal((await page.evaluate(()=>window.mappingHarness.calls.filter(c=>c[0]==='POST'))).length,1);await page.screenshot({path:out+'/prepared.png'});
   }finally{await context.close();}
  });
  await t.test('offline retains selection; success response loss resolves with GET and no repeated POST',async()=>{
   const{context,page}=await open();try{await page.getByRole('combobox').selectOption('weight');await page.evaluate(()=>window.mappingHarness.offline());await page.getByRole('button',{name:'核对字段',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(await page.getByRole('combobox').inputValue(),'weight');await page.evaluate(()=>window.mappingHarness.online());await page.getByRole('button',{name:'核对状态',exact:true}).click();await page.getByRole('button',{name:'重试本次核对'}).waitFor();await page.evaluate(()=>window.mappingHarness.lose());await page.getByRole('button',{name:'重试本次核对'}).click();await page.getByRole('alert').waitFor();const n=(await page.evaluate(()=>window.mappingHarness.calls.filter(c=>c[0]==='POST'))).length;await page.getByRole('button',{name:'核对状态',exact:true}).click();await page.getByRole('button',{name:'确认导入',exact:true}).waitFor();assert.equal((await page.evaluate(()=>window.mappingHarness.calls.filter(c=>c[0]==='POST'))).length,n);await page.screenshot({path:out+'/recovered.png'});}finally{await context.close();}
  });
  await t.test('definitive row errors expose no meaningless recovery or confirm action',async()=>{
   const context=await browser.newContext({viewport:{width:390,height:860},recordVideo:{dir:out+'/video'}});
   try{
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:19501/scripts/fixtures/research-data-mapping-harness.html?invalidCell');
    await page.getByRole('alert').filter({hasText:'第3行第3列'}).waitFor();
    assert.equal(await page.getByRole('button',{name:/核对状态|确认导入|重试/}).count(),0);
    assert.equal(await page.evaluate(()=>window.mappingHarness.calls.filter(c=>c[0]==='POST').length),1);
    await page.screenshot({path:out+'/invalid-cell.png'});
   }finally{await context.close();}
  });
  await t.test('known 409 keeps choices editable after status GET and page refresh',async()=>{
   const{context,page}=await open();try{await page.getByRole('combobox').selectOption('weight');await page.evaluate(()=>window.mappingHarness.rejectNext());await page.getByRole('button',{name:'核对字段',exact:true}).click();await page.getByRole('alert').waitFor();await page.getByRole('button',{name:'核对状态',exact:true}).click();await page.getByRole('combobox').waitFor({timeout:1500});assert.equal(await page.getByRole('combobox').inputValue(),'weight');await page.reload();await page.getByRole('combobox').waitFor({timeout:1500});assert.equal(await page.getByRole('combobox').inputValue(),'weight');await page.getByRole('button',{name:'核对字段',exact:true}).click();await page.getByRole('button',{name:'确认导入',exact:true}).waitFor();}finally{await context.close();}
  });
  await t.test('changed target requires explicit fresh choices without reupload',async()=>{
   const{context,page}=await open();try{await page.getByRole('combobox').selectOption('weight');await page.evaluate(()=>window.mappingHarness.changeVersion());await page.getByRole('button',{name:'核对字段',exact:true}).click();await page.getByRole('button',{name:'重新核对字段',exact:true}).click();await page.getByRole('combobox').waitFor();assert.equal(await page.getByRole('combobox').inputValue(),'');await page.getByRole('combobox').selectOption('weight');await page.getByRole('button',{name:'核对字段',exact:true}).click();await page.getByRole('button',{name:'确认导入',exact:true}).waitFor();}finally{await context.close();}
  });
  await t.test('held owner response cannot replace the newly selected identity',async()=>{
   const{context,page}=await open();try{await page.getByRole('combobox').selectOption('weight');await page.evaluate(()=>window.mappingHarness.hold());await page.getByRole('button',{name:'核对字段',exact:true}).click();await page.getByRole('button',{name:'切身份'}).click();await page.getByRole('combobox').waitFor();await page.evaluate(()=>window.mappingHarness.release());await page.waitForFunction(()=>!document.querySelector('.research-data-import[aria-busy="true"]'));assert.equal(await page.getByRole('button',{name:'确认导入',exact:true}).count(),0);assert.equal(await page.getByRole('combobox').inputValue(),'');await page.screenshot({path:out+'/identity.png'});}finally{await context.close();}
  });assert.deepEqual(errors,[]);
 }finally{writeFileSync(out+'/result.json',JSON.stringify({errors,evidence:out,modelCalls:0}));await browser.close();console.log(JSON.stringify({evidence:out,errors}));}
});
