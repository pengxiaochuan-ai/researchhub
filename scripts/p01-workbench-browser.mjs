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
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/api/**',async route=>{
 const {pathname,searchParams}=new URL(route.request().url());
 const who=actor;
 calls.push(pathname);
 const reply=json=>route.fulfill({json});
 if(pathname===me)return reply({accountId:who,tenantId:'test',username:who,displayName:who,authVersion:0,role:'researcher',isTenantAdmin:false,studyGroups:[]});
 if(pathname===admission)return reply({id:'request-'+who,accountId:who,status:'approved',revision:1,materialVersion:1,material:{registration:{displayName:who}},events:[],canSupplement:false,canResubmit:false});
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
}finally{release?.();await page.context().close();await browser.close();}
