import test from 'node:test';
import assert from 'node:assert/strict';
import {openAgentProjectDraft,prefillAgentProject} from '../src/agent-project-origin.js';
import {readResearchProjectRoute} from '../src/research-projects-session.js';
import {readMaterialKnowledgeTarget} from '../src/session-material-session.js';
import {readContext} from '../src/route-context.js';
import {createProjectPreparation} from '../src/project-preparation-session.js';

const ref={studyGroupId:'g',researchProjectId:'p',sessionId:'private-session',messageId:'private-message',version:'a'.repeat(64)};
const token='r'.repeat(100);
test('AI01 navigates using a private handoff only and unrelated route context never forwards it',async()=>{
 for(const plan of [false,true]){
  let href;
  await openAgentProjectDraft({...ref,question:'私人原文'},{
   plan,navigate:value=>{href=value;},fetchImpl:async(path,options)=>{
    assert.equal(path,'/api/research-projects/agent-handoff');
    assert.equal(options.credentials,'same-origin');assert.deepEqual(JSON.parse(options.body),{purpose:plan?'plan':'project',...ref});
    return Response.json({token});
   }
  });
  const url=new URL(href,'https://local.invalid');
  assert.equal(url.pathname,plan?'/pages/k01/':'/pages/q01/');
  assert.doesNotMatch(decodeURIComponent(href),/私人原文|private-session|private-message|version/);
  assert.deepEqual(readContext(url.search),{});
  const route=plan?readMaterialKnowledgeTarget(url.search):readResearchProjectRoute('q01',url.search);
  assert.equal(route.sourceAgentResult,token);
  for(const extra of ['&sourceAgentResult='+token,'&projectIntentId=draft','&sourceOpportunityId=foreign','&kbId=foreign']){
   if(plan)assert.equal(readMaterialKnowledgeTarget(url.search+extra).kind,'invalid');
   else assert.throws(()=>readResearchProjectRoute('q01',url.search+extra));
  }
 }
});
test('rechecking a source preserves changed fields and failed handoffs do not silently open generic drafts',async()=>{
 const first={title:'题目',question:'原问题',hubKey:'lingshu-xinyu',pico:{p:'人群',i:'干预'}};
 const edited={...first,title:'已修改',pico:{...first.pico,c:'本人填写'}};
 const refreshed=prefillAgentProject(edited,{...first,title:'重新读取',question:'更新问题',pico:{...first.pico,c:'其他'}},first);
 assert.equal(refreshed.title,edited.title);assert.equal(refreshed.question,'更新问题');assert.equal(refreshed.pico.c,'本人填写');
 await assert.rejects(openAgentProjectDraft(ref,{fetchImpl:async()=>Response.json({message:'来源失效'},{status:409}),navigate:()=>assert.fail('must not navigate')}),/来源失效/);
});
test('preserve only non-content operation proof on interruption and recover the original draft without another POST',async()=>{
 const storage=new Map(),requests=[];
 const init={scope:()=>({actorId:'actor',authVersion:1,route:'/pages/q01/'}),creationScope:'source-agent-'+token.slice(0,32),key:()=> 'request-agent-01',
  storage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  request:async(path,opt)=>{requests.push({path,opt});throw Object.assign(Error('lost'),{unknown:true});}};
 const flow=createProjectPreparation(init);
 await assert.rejects(flow.start({mode:'draft',values:{title:'合成题目',sourceAgentResult:token}}));
 assert.equal(requests[0].opt.body.sourceAgentResult,token);
 assert.doesNotMatch(JSON.stringify([...storage]),/合成题目|r{100}/);
 const marker=flow.pending();
 const resumed=createProjectPreparation({...init,request:async(path,opt)=>{
  assert.ok(!opt?.method);assert.doesNotMatch(path,/r{100}/);
  const current={item:{id:'project',version:1,title:'合成题目',study:null}};
  return {...current,current,receipt:{action:'intent.create',targetId:'project',requestKey:marker.requestKey,requestHash:marker.requestHash,authVersion:1}};
 }});
 const recovered=await resumed.recover();
 assert.equal(recovered.item.id,'project');assert.equal(recovered.item.study,null);assert.equal(resumed.pending(),null);
});
