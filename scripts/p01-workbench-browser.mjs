// Local browser regression. Only synthetic responses, no account or stored session.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
const pw=await import(process.env.RH_PLAYWRIGHT?join(process.env.RH_PLAYWRIGHT,'index.js'):'playwright');
const dir='docs/testing/evidence/p01-refresh-'+Date.now();
mkdirSync(dir,{recursive:true});
const browser=await (pw.chromium??pw.default.chromium).launch({channel:'chrome'});
const page=await browser.newPage({recordVideo:{dir}});
page.setDefaultTimeout(10000);
const me='/api/auth/me',admission='/api/hubs/lingshu-xinyu/admission';
const panels=['/api/my-research/overview','/api/research-directory','/api/research-studies/protocol-reviews'];
let actor='first',release,hold=false,revision=0;
const calls=[],errors=[];
const gates=new Map([me,admission,panels[0]].map(path=>{
 let resolve;
 const promise=new Promise(done=>{resolve=done;});
 return [path,{promise,resolve}];
}));
let failure,admissionStatus='approved';
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/api/**',async route=>{
 const {pathname,searchParams}=new URL(route.request().url());
 const who=actor;
 calls.push(pathname);
 if(gates.has(pathname))await gates.get(pathname).promise;
 if(failure===pathname)return route.fulfill({status:503,json:{message:'服务暂时不可用'}});
 const reply=json=>route.fulfill({json});
 if(pathname===me)return reply({accountId:who,tenantId:'test',username:who,displayName:who,authVersion:0,role:'researcher',isTenantAdmin:false,studyGroups:[]});
 if(pathname===admission)return reply({id:'request-'+who,accountId:who,status:admissionStatus,revision:1,materialVersion:1,material:{registration:{displayName:who}},events:[],canSupplement:false,canResubmit:false});
 if(pathname===panels[0])return reply({profile:{displayName:who,tenantName:'test'},summary:{projectCount:0,myOpenTaskCount:0,ownDraftCount:0},studyGroups:[],drafts:[],tasks:[],activity:[]});
 if(pathname===panels[1])return reply({items:[],nextCursor:null,total:0,capabilities:{canCreateProject:false}});
 if(pathname===panels[2]){
  if(searchParams.get('view')!=='workbench')errors.push('unexpected projection');
  const title=who+'-'+(++revision);
  if(hold){hold=false;await new Promise(resolve=>{release=resolve;});}
  return reply({items:[{studyId:'study',studyTitle:'合成研究',protocol:{id:'plan',status:'pending_review',title,versionNumber:1}}],nextCursor:null});
 }
 return route.abort();
});
const restore=()=>page.evaluate(()=>{
 window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
 document.dispatchEvent(new Event('visibilitychange'));
 window.dispatchEvent(new Event('focus'));
});
function check(expected){assert.deepEqual(calls.splice(0).sort(),[...expected].sort());}
try{
 await page.goto('http://127.0.0.1:19501/pages/p01/');
 const loading=page.locator('main .p01-loading');
 let box;
 for(const [path,next] of [[me,admission],[admission,panels[0]],[panels[0],null]]){
  await loading.waitFor({timeout:3000});
  const text=await page.locator('main').innerText();
  assert.match(text,/我的工作台/);
  assert.doesNotMatch(text,/加入|核对|核验|first|个人知识库/);
  assert.equal(await loading.locator('a,button,input').count(),0);
  if(next)assert(!calls.some(k=>panels.includes(k)));
  const frame=await loading.boundingBox();
  if(box)assert.deepEqual(frame,box);
  box=frame;
  await page.screenshot({path:join(dir,'wait-'+path.split('/').at(-1)+'.png')});
  const request=next&&page.waitForRequest(r=>new URL(r.url()).pathname===next);
  gates.get(path).resolve();
  if(request)await request;
 }
 const decision=page.locator('#p01-decisions .decisionLink');
 await decision.filter({hasText:'first-1'}).waitFor();
 await page.locator('.personal-project-more').waitFor();
 check([me,admission,...panels]);
 await restore();
 await decision.filter({hasText:'first-2'}).waitFor();
 await page.locator('.personal-project-more').waitFor();
 check([me,...panels]);
 hold=true;
 await restore();
 for(let i=0;i<80&&!release;i++)await page.waitForTimeout(50);
 assert(release);
 actor='second';
 await page.evaluate(()=>window.dispatchEvent(new Event('qiyan:auth-changed')));
 await decision.filter({hasText:'second-4'}).waitFor();
 release();
 await page.waitForTimeout(200);
 assert.equal(await decision.innerText(),'second-4');
 assert.deepEqual(errors,[]);
 await page.screenshot({path:join(dir,'restored.png')});
 console.log('PASS: one read per panel on restore; previous identity cannot overwrite a new session.');
 for(const path of [me,admission]){
  calls.length=0;
  failure=path;
  await page.reload();
  await page.getByRole('button',{name:'重新核对',exact:true}).waitFor();
  assert(!calls.some(k=>panels.includes(k)));
  assert.doesNotMatch(await page.locator('main').innerText(),/加入灵枢心域|正在核对加入审核/);
  failure=null;
  await page.getByRole('button',{name:'重新核对',exact:true}).click();
  await decision.waitFor();
 }
 failure=panels[0];
 await page.reload();
 await page.getByRole('heading',{name:'首页数据暂时不可用'}).waitFor();
 failure=null;
 await page.getByRole('button',{name:'重新读取',exact:true}).click();
 await decision.waitFor();
 await page.setViewportSize({width:390,height:844});
 let releaseMobile;
 const mobile=new Promise(resolve=>{releaseMobile=resolve;});
 gates.set(admission,{promise:mobile,resolve:releaseMobile});
 await page.reload();
 await loading.waitFor();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:join(dir,'mobile-loading.png')});
 releaseMobile();
 await decision.waitFor();
 await page.setViewportSize({width:1280,height:720});
 for(const [status,title] of [['pending','加入申请待审核'],['needs_information','请补充指定资料'],['rejected','本次申请未通过']]){
  calls.length=0;
  admissionStatus=status;
  await page.reload();
  await page.getByRole('heading',{name:title}).waitFor();
  assert(!calls.some(k=>panels.includes(k)));
 }
 assert.deepEqual(errors,[]);
 console.log('PASS: neutral loading, identity and admission recovery, restricted states.');
}finally{for(const gate of gates.values())gate.resolve();release?.();await page.context().close();await browser.close();}
