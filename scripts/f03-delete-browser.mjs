// Run with authenticated local synthetic browser contexts. Never select existing rows by position.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync} from 'node:fs';

export async function verifyContentDelete({admin,member,guest,base}){
 assert.equal(base,'http://127.0.0.1:19501');
 const prefix='资讯管理合成验证 '+randomUUID().slice(0,8);
 const out='docs/testing/evidence/f03-delete-1229/';
 mkdirSync(out,{recursive:true});
 const manage='/api/hubs/lingshu-xinyu/content-management';
 const pub='/api/public/hubs/lingshu-xinyu/academic-content';
 const url=base+'/pages/g02/?view=academic-content&q='+encodeURIComponent(prefix);
 const page=await admin.newPage(),visitor=await member.newPage(),errors=[],writes=[];
 const request=(actor,path,data)=>actor.request.fetch(base+path,{method:data?'POST':'GET',maxRedirects:0,headers:{Origin:base,'X-ResearchHub-Request':'session-v1'},data});
 const button=(name,parent=page)=>parent.getByRole('button',{name,exact:true});
 const label=name=>page.getByLabel(name,{exact:true});
 const check=name=>page.getByRole('radio',{name,exact:true}).check();
 const capture=key=>page.screenshot({path:out+key+'.png'});
 const dialog=page.getByRole('dialog');
 const row=title=>page.locator('.academic-table tbody tr').filter({hasText:title});
 const getList=async()=>{const r=await request(admin,manage+'?q='+encodeURIComponent(prefix));assert.equal(r.status(),200);return r.json();};
 const read=async id=>{const r=await request(admin,manage+'/'+id);assert.equal(r.status(),200);return r.json();};
 const created=new Set();
 page.setDefaultTimeout(8500);
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/deletions'))writes.push(new URL(r.url()).pathname);});
 async function save(){
  await button('保存草稿').click();
  await page.getByText('草稿已保存。',{exact:true}).waitFor();
  const id=new URL(page.url()).searchParams.get('contentId');
  assert(id);
  const record=await read(id);
  assert(record.draft.title.startsWith(prefix));
  created.add(id);
  return record;
 }
 async function publish(title){
  await button('发布').click();
  await button('确认发布',dialog).click();
  await button('知道了',dialog).click();
  await row(title).waitFor();
 }
 async function remove(title,id,lose=false){
  assert(created.has(id));
  const target=row(title);
  assert.equal(await target.getAttribute('data-content-id'),id);
  const count=writes.length;
  await button('删除',target).click();
  assert((await dialog.innerText()).includes(title));
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(writes.length,count);
  await button('删除',target).click();
  if(lose){
   await capture('published-confirm');
   await page.route('**/content-management/'+id+'/deletions',async route=>{
    const result=await route.fetch();
    assert.equal(result.status(),200);
    await route.abort('failed');
   },{times:1});
  }
  await button('确认删除',dialog).click();
  await page.getByText('已删除“'+title+'”。',{exact:true}).waitFor();
  await target.waitFor({state:'detached'});
  await button('新建内容').waitFor();
  assert.equal(writes.length,count+1);
  assert.equal((await request(admin,manage+'/'+id)).status(),404);
  const hist=await (await request(admin,manage+'/'+id+'/history')).json();
  assert.equal(hist.items[0].action,'delete');
  assert.equal(hist.items.filter(x=>x.action==='delete').length,1);
  assert(!(await getList()).items.some(i=>i.id===id));
 }
 try{
  const initial=await getList();
  assert.equal(initial.canDelete,true);assert.equal(initial.total,0);
  await page.goto(url);
  await button('新建内容').click();
  const news=prefix+' 公开资讯';
  await label('标题（必填）').fill(news);
  await label('正文（发布必填）').fill('仅作软件验证，无真实活动或研究信息。');
  assert.equal(await label('可见范围').inputValue(),'members');
  assert.equal(await page.locator('input[name=academic-source]:checked').count(),0);
  await button('发布').click();
  await page.getByText('请选择内容来源。').waitFor();
  assert.equal((await getList()).total,0);
  await check('本团队原创');
  await label('可见范围').selectOption('public');
  assert.equal(await label('来源说明（发布必填）').count(),0);
  await capture('original');
  await button('添加资料链接').click();
  await label('资料名称').fill('合成资料');
  await label('HTTPS原站链接').fill('https://example.org/academic-qa');
  await label('该资料使用依据').fill('本次合成资料发布验证');
  const first=await save();
  assert.equal(first.draft.source,'本团队原创');assert(first.draft.rights);
  await publish(news);
  const visible=await request(guest,pub+'/'+first.id);
  assert.equal(visible.status(),200);const reader=await visible.json();assert(!('rights' in reader));
  const resource=pub+'/'+first.id+'/resources/'+reader.resources[0].key;
  assert.equal((await request(guest,resource)).status(),302);
  const current=await read(first.id);
  const denied=await request(member,manage+'/'+first.id+'/deletions',{baseRevision:current.revision,requestKey:randomUUID()});
  assert.equal(denied.status(),403);
  await visitor.goto(url);
  await visitor.waitForLoadState('networkidle',{timeout:6500}).catch(()=>{});
  assert.equal(await button('删除',visitor).count(),0);
  await visitor.screenshot({path:out+'member.png'});
  await remove(news,first.id,true);
  assert.equal((await request(guest,resource)).status(),404);
  assert.equal((await request(member,resource.replace('/public',''))).status(),404);
  console.log('Old public and member resource URLs no longer accessible');
  assert.equal((await request(guest,pub+'/'+first.id)).status(),404);
  assert.equal((await request(member,pub.replace('/public','')+'/'+first.id)).status(),404);
  console.log('Published original, ordinary member denied, Esc, response loss, receipt and public/member removal passed');
  await button('新建内容').click();
  const event=prefix+' 活动草稿';
  await label('内容类型').selectOption('event');
  await label('标题（必填）').fill(event);
  const second=await save();
  assert(!second.draft.source&&!second.draft.rights);
  await button('返回内容列表').click();
  await remove(event,second.id);
  console.log('Event draft without source and delete passed');
  await button('新建内容').click();
  const other=prefix+' 合作方通知';
  await label('标题（必填）').fill(other);
  await label('正文（发布必填）').fill('本机合成通知');
  await check('转载或其他来源');
  await label('来源说明（发布必填）').fill('合成合作方');
  await label('内容使用依据（发布必填）').fill('本次合成软件验收');
  await check('本团队原创');await check('转载或其他来源');
  assert.equal(await label('来源说明（发布必填）').inputValue(),'合成合作方');
  assert.equal(await label('内容使用依据（发布必填）').inputValue(),'本次合成软件验收');
  await capture('manual');
  const third=await save();
  await publish(other);
  await button('编辑',row(other)).click();
  await button('撤下').click();
  await page.getByLabel('撤下原因').fill('本机合成验证结束');
  await button('确认撤下',dialog).click();
  await page.getByText('已撤下，平台不再交付此内容。').waitFor();
  await button('返回内容列表').click();
  await remove(other,third.id);
  assert.equal((await getList()).total,0);
  assert.deepEqual(errors,[]);
  await capture('done');
  console.log('Manual source preservation, withdrawn removal, 3/3 receipts and no remaining list entries passed');
 }catch(e){await capture('failed').catch(()=>{});throw e;}
 finally{await Promise.all([page.close(),visitor.close()]);await page.video()?.saveAs(out+'admin.webm');await visitor.video()?.saveAs(out+'member.webm');}
}
