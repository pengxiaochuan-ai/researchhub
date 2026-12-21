import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDependencies} from './dependencies.mjs';
import {createRuntimeChatController} from './chat.mjs';

const {load,require}=runtimeDependencies();
const user={tenantId:'t',accountId:'a',studyGroupId:'s',researchProjectId:'p'};
function failed(id,path,reason='quantity'){
 return {id,userMessageId:'m'+id,status:'failed',errorCode:'KNOWLEDGE_CHAT_FAILED',
  errorMessage:'HUB_DESIGN_OUTPUT_INVALID:'+reason+':'+path+':'+'a'.repeat(64)+':evidence-saved'};
}
function fixture(jobs,rows=[]){
 const queries=[];
 const chat={agentId:'agent',requireReady:async()=>{},sessions:{
  assertKnowledgeSession:async()=>({agentId:'agent',contextKey:'hub:lingshu-xinyu'}),
 },projectHub:async(_u,_s,messages)=>messages,read:async(actor,fn)=>{
  assert.equal(actor,user);
  return fn({$queryRaw:async(sql,...args)=>{queries.push({sql:sql.join('?'),args});return rows;}});
 }};
 const source={jobs,messages:jobs.map(j=>({id:j.userMessageId,role:'user',meta:{requestKey:'ignored-client-content'}}))};
 const Controller=createRuntimeChatController({require,load,getChat:()=>chat,getQueue:()=>({state:async()=>source})});
 const c=new Controller();
 return {queries,chat,state:()=>c.state({user},'session',{}),commands:()=>c.commands({user},'session')};
}

test('design failures carry a safe location and only verified usage for that job on state and commands',async()=>{
 const jobs=[failed('first','options.2.fit'),failed('second','summary'),failed('third','options.0.controls')];
 const f=fixture(jobs,[{id:'third',totalTokens:47},{id:'first',totalTokens:3545}]);
 const feedback=[
  {reason:'quantity',field:'fit',optionNumber:3,actualTokens:3545},
  {reason:'quantity',field:'summary',actualTokens:null},
  {reason:'quantity',field:'controls',optionNumber:1,actualTokens:47},
 ];
 const state=await f.state();
 assert.deepEqual(state.jobs.map(j=>j.designFailure),feedback);
 assert.deepEqual(state.jobs.map(j=>j.errorMessage),jobs.map(j=>j.errorMessage));
 assert.ok(jobs.every(j=>!Object.hasOwn(j,'designFailure')));
 assert.equal(f.queries.length,1);
 const {args,sql}=f.queries[0];
 assert.deepEqual(args,['t','a','s','p','session',['first','second','third']]);
 assert.match(sql,/r\.status='settled'/);
 assert.match(sql,/r\."reconciliationUsageRecordId"=u\.id/);
 assert.match(sql,/r\."actualTokens"=u\."totalTokens"/);
 assert.match(sql,/u\."sessionId"=j\."sessionId"/);
 assert.match(sql,/u\."usedMock"=false/);
 const commands=await f.commands();
 assert.deepEqual(commands.recent.map(j=>j.designFailure),feedback);
 assert.deepEqual(commands.items.map(j=>j.designFailure),feedback);
});

test('no billing read for other jobs, invalid paths or unverified error formats',async()=>{
 const j=failed('id','summary');
 const jobs=[{...j,status:'completed'},{...j,errorCode:'OTHER'},failed('x','options.5.fit'),failed('y','options.1.body'),
  {...j,errorMessage:j.errorMessage+':raw'},failed('z','unknown'),failed('q','root','unsafe')];
 const f=fixture(jobs);
 assert.deepEqual((await f.state()).jobs,jobs);
 assert.equal(f.queries.length,0);
});

test('old missing or invalid receipts do not become zero consumption',async()=>{
 const jobs=[failed('x','missing.0'),failed('y','examples.1','source'),failed('z','options.0','schema'),
  {...failed('w','root','json'),errorMessage:'HUB_DESIGN_OUTPUT_INVALID:json:root:'+'f'.repeat(64)}];
 const f=fixture(jobs,[{id:'x',totalTokens:-1},{id:'y',totalTokens:null},{id:'z',totalTokens:0}]);
 assert.deepEqual((await f.state()).jobs.map(j=>j.designFailure),[
  {reason:'quantity',field:'missing',actualTokens:null},{reason:'source',field:'examples',actualTokens:null},
  {reason:'schema',field:'options',optionNumber:1,actualTokens:0},{reason:'json',field:'root',actualTokens:null},
 ]);
});

test('session ownership is enforced before accessing any failure or usage',async()=>{
 const f=fixture([failed('x','summary')]);
 f.chat.sessions.assertKnowledgeSession=async()=>{throw Object.assign(Error('no access'),{status:403});};
 await assert.rejects(f.state,e=>e.getStatus()===403);
 assert.equal(f.queries.length,0);
});

test('synthesis failures show only settled usage or explicitly unknown usage',async()=>{
 const jobs=['known','pending'].map(id=>({...failed(id,'root'),errorMessage:'SMART_OUTPUT_INVALID'}));
 const result=await fixture(jobs,[{id:'known',totalTokens:24}]).state();
 assert.deepEqual(result.jobs.map(j=>j.synthesisFailure),[{actualTokens:24},{actualTokens:null}]);
 assert(!result.jobs.some(j=>j.designFailure));
});
