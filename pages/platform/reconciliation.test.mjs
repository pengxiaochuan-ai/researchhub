// In-memory build and browser fixtures only. Never reaches a deployed server.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {build} from 'vite';

const playwright=process.env.PLATFORM_PLAYWRIGHT;
test('platform reconciliations: filters, evidence, read-only scope, safe confirmations', {skip:!playwright}, async t=>{
  const {default:{chromium}}=await import(playwright);
  const {output}=await build({configFile:false,publicDir:false,logLevel:'error',build:{
    write:false,rollupOptions:{input:'pages/platform/index.html'},
  }});
  const browser=await chromium.launch({headless:true,channel:'chrome'});
  t.after(()=>browser.close());
  const dir=process.env.PLATFORM_EVIDENCE_DIR;
  if(dir)await mkdir(dir,{recursive:true});
  const c=await browser.newContext({locale:'zh-CN',recordVideo:dir?{dir}:undefined});
  const tenant={id:'test',name:'合成租户',pendingCount:1,status:'active',permissions:['read','resolve']};
  const ref='SUPPLIER-EXAMPLE-001',longId='a'.repeat(115);
  let provider={state:'partial',advance:'12500',model:'deepseek-v4-pro',partialTokens:7103,attempts:2,
    references:[longId],httpStatus:200,advice:'补齐调用回执后再核对。'};
  const checks=[],commits=[],errors=[];
  const data=()=>({id:'hold1',tenantId:tenant.id,tenantName:tenant.name,reserved:'12500',
    time:'2026-11-21T23:00:00Z',business:'科研问答',account:'账号 · 00000',provider,
    message:'本笔仍待核对。',fingerprint:'b'.repeat(64),canRelease:['verified_no_charge','no_charge_candidate'].includes(provider.state),
    canSettle:provider.state==='verified_charge',actual:provider.state==='verified_charge'?'8104':null});
  const page=await c.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(6000);
  const origin='https://platform.invalid',entry=origin+'/platform/tokens/reconciliation/';
  await page.route('**/*',async route=>{
    const req=route.request(),{origin:base,pathname:path,searchParams:q}=new URL(req.url());
    if(base!==origin)return route.abort();
    const json=value=>route.fulfill({json:value});
    if(path.startsWith('/api/platform/')){
      if(path.endsWith('/me'))return json({id:'demo',name:'合成操作人',tenants:[tenant]});
      if(path.endsWith('/activity'))return json({});
      if(path.endsWith('/tenants'))return json({items:[tenant]});
      if(path.endsWith('/reconciliations')){
        checks.push([q.get('review'),q.get('page')]);
        return json({items:[data()],page:1,total:1,pageSize:15});
      }
      if(path.endsWith('/preview'))return json(data());
      if(path.endsWith('/confirm')){
        const body=req.postDataJSON();commits.push(body);
        return json({key:body.key,status:'completed',amount:'8104',message:'已完成'});
      }
      errors.push(path);
      return route.abort();
    }
    const file=output.find(f=>f.fileName===(req.isNavigationRequest()?'pages/platform/index.html':path.slice(1)));
    if(!file)return route.abort();
    return route.fulfill({body:file.code??file.source,contentType:path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html'});
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  const dialog=page.getByRole('dialog');
  const fit=async selector=>assert.equal(await page.locator(selector).evaluateAll(
    nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1)),true,selector);
  await page.goto(entry);
  await page.getByText('已知至少 7,103 Token',{exact:true}).waitFor();
  assert.equal(checks[0][0],null);
  for(const [name,value] of [['已满 24 小时','aged'],['已垫付','advanced'],['待补凭据','missing'],['全部',null]]){
    await button(name).click();await button('核对').waitFor();
    assert.deepEqual(checks.at(-1),[value,'1']);
  }
  for(const width of [1440,1366,1920,720,390,320]){
    await page.setViewportSize({width,height:width===720?450:900});
    await fit('html, .platform-main, .pt-table-wrap');
    if(dir&&[1440,390].includes(width))await page.screenshot({path:dir+'/rows-'+width+'.png'});
    await button('核对').click();
    await dialog.getByText(longId).waitFor();
    await fit('dialog,.pt-evidence');
    assert.equal(await dialog.getByRole('button').count(),1);
    if(dir&&[1440,390].includes(width))await page.screenshot({path:dir+'/preview-'+width+'.png'});
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.equal(await button('核对').evaluate(node=>node===document.activeElement),true);
  }
  provider={state:'verified_no_charge',advance:'0',evidenceRef:null};
  const release=button('已核实未计费，确认释放');
  await button('核对').click();await release.waitFor();
  assert(await release.isDisabled());
  await button('取消').click();
  provider.evidenceRef=ref;
  await button('核对').click();
  await dialog.getByText(ref).waitFor();
  assert.equal(await dialog.locator('input').count(),0);
  await release.click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(commits.length,1);
  assert.equal(commits[0].evidence,ref);
  assert.equal(commits[0].action,'release');
  provider={state:'verified_charge',advance:'0',evidenceRef:ref};
  await button('核对').click();
  await dialog.getByText('8,104 Token').waitFor();
  await button('确认按实际用量结算').click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(commits.length,2);
  assert.equal(commits[1].action,'settle');
  assert.equal(commits[1].evidence,'');
  provider={state:'no_charge_candidate',httpStatus:402,advance:'0'};
  await button('核对').click();
  await dialog.getByText('HTTP 402').waitFor();
  assert(await release.isDisabled());
  await dialog.getByLabel('外部未计费凭证编号').fill(ref);
  assert(await release.isEnabled());
  await button('取消').click();
  assert.equal(commits.length,2);
  provider={state:'verified_charge',advance:'0',references:[longId],evidenceRef:ref};
  tenant.permissions=['read'];
  await page.reload();
  await button('查看详情').click();
  await dialog.getByText('仅核销人员可查看').waitFor();
  assert.equal(await dialog.getByText(longId).count(),0);
  assert.equal(await dialog.getByText(ref).count(),0);
  assert.equal(await button('核对').count(),0);
  assert.equal(await dialog.getByRole('button').count(),1);
  await button('关闭').click();
  assert.deepEqual(errors,[]);
  await c.close();
});
