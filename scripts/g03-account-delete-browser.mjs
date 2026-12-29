// Only accepts synthetic browser contexts and a newly minted, inactive local fixture.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync} from 'node:fs';

export async function verifyAccountDelete({admin,member,base,fixture,out}){
 assert.equal(base,'http://127.0.0.1:19501');
 assert.match(fixture.id,/^rh-g03-delete-[a-f0-9-]{36}$/);
 assert.equal(fixture.email,fixture.id+'@example.test');
 assert.equal(fixture.name,'合成账号删除验证 '+fixture.id.slice(-8));
 mkdirSync(out,{recursive:true});
 const root=base+'/api/governance-users/';
 const endpoint=root+'accounts/'+fixture.id,change=endpoint+'/status';
 const list=root+'accounts?q='+encodeURIComponent(fixture.email);
 const page=await admin.newPage(),visitor=await member.newPage();
 const errors=[],requests=[],receipts=[];
 const btn=(name,parent=page)=>parent.getByRole('button',{name,exact:true});
 const dialog=page.getByRole('dialog'),search=page.getByLabel('查找账号');
 const row=page.locator('.gu-accounts tbody tr').filter({hasText:fixture.email});
 const capture=name=>page.screenshot({path:out+name+'.png'});
 const read=async url=>{
  const response=await admin.request.get(url);
  assert.equal(response.status(),200);
  return response.json();
 };
 async function accounts(p){
  p.setDefaultTimeout(12500);
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base+'/pages/g03/');
  await p.getByRole('tab',{name:'账号',exact:true}).click();
 }
 const info=await read(endpoint);
 assert.equal(info.id,fixture.id);assert.equal(info.email,fixture.email);
 assert.equal(info.displayName,fixture.name);assert.equal(info.status,'disabled');
 assert.equal(info.canDelete,true);assert.deepEqual(info.disableBlockers,[]);
 const me=await read(base+'/api/auth/me');
 assert.equal(me.role,'tenant_admin');assert(me.isTenantAdmin);
 assert.equal((await read(root+'accounts/'+me.accountId)).canDelete,false);
 await accounts(visitor);
 await visitor.getByText(/当前账号没有租户账号管理权限/).waitFor();
 assert.equal(await btn('删除',visitor).count(),0);
 assert.equal((await member.request.get(list)).status(),403);
 const denied=await member.request.post(change,{headers:{Origin:base,'X-ResearchHub-Request':'session-v1'},
  data:{status:'deleted',expectedVersion:info.version,requestKey:randomUUID()}});
 assert.equal(denied.status(),403);
 assert.equal((await read(endpoint)).version,info.version);
 await visitor.screenshot({path:out+'member.png'});
 await accounts(page);
 await page.locator('.gu-accounts tbody tr').first().waitFor();
 async function filter(email){
  await search.fill(email);
  const loaded=page.waitForResponse(r=>r.url().startsWith(root+'accounts?')&&new URL(r.url()).searchParams.get('q')===email);
  await btn('查询').click();assert((await loaded).ok());
 }
 await filter(me.username);
 const ownRow=page.locator('.gu-accounts tbody tr').filter({hasText:me.username});
 await ownRow.waitFor();
 assert.equal(await btn('删除',ownRow).count(),0);
 await filter(fixture.email);
 await row.waitFor();assert.equal(await row.count(),1);
 await btn('查看',row).click();await btn('恢复账号',dialog).waitFor();
 await btn('取消',dialog).click();
 const remove=btn('删除',row);
 await page.route(root+'accounts/*/status',async route=>{
  const req=route.request();
  if(req.url()!==change||req.method()!=='POST'||requests.length>=2){
   errors.push('unexpected mutation');await route.abort();return;
  }
  const payload=req.postDataJSON();
  requests.push(payload);
  if(payload.status!=='deleted'||payload.expectedVersion!==info.version){
   errors.push('wrong deletion payload');await route.abort();return;
  }
  // First request never reaches the server. Retry commits, but its response is lost.
  if(requests.length===2){
   assert.deepEqual(requests[0],requests[1]);
   const committed=await route.fetch({maxRetries:0,maxRedirects:0});
   if(!committed.ok())errors.push('commit status '+committed.status());
  }
  await route.abort('connectionreset');
 });
 page.on('response',r=>{if(r.url().startsWith(root+'account-receipts/'))receipts.push(r.status());});
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:900});
  await remove.scrollIntoViewIfNeeded();await capture('list-'+width);
  await remove.click();
  await btn('确认删除',dialog).waitFor();
  assert((await dialog.innerText()).includes(fixture.email));
  assert((await dialog.innerText()).includes('无法恢复'));
  assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await capture('confirm-'+width);
  if(width===390)await btn('取消',dialog).click();else await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert(await remove.evaluate(button=>document.activeElement===button));
  assert.equal(requests.length,0);
 }
 await page.setViewportSize({width:1440,height:960});
 await remove.click();await btn('确认删除',dialog).click();
 await btn('重试删除',dialog).waitFor();
 assert.equal(requests.length,1);
 assert.equal((await read(endpoint)).version,info.version);
 await capture('retry');
 await btn('重试删除',dialog).click();
 await page.getByText('账号已删除。',{exact:true}).waitFor();
 await page.getByText('没有符合条件的账号。',{exact:true}).waitFor();
 assert.equal(await search.inputValue(),fixture.email);
 assert.equal(await row.count(),0);assert.equal(requests.length,2);
 assert.deepEqual(receipts,[404,200]);
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('rh-governance-pending')),null);
 const receipt=await read(root+'account-receipts/'+requests[0].requestKey);
 assert.equal(receipt.result.status,'deleted');assert.equal(receipt.result.id,fixture.id);
 assert.equal((await read(list)).total,0);
 assert.equal((await admin.request.get(endpoint)).status(),404);
 assert.deepEqual(errors,[]);
 await capture('deleted');
 return {member:denied.status(),selfHidden:true,cancel:true,attempts:requests.length,delivered:1,receipts,oldDetail:404,visible:0,errors};
}
