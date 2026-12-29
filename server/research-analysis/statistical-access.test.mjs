import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveStatistics} from './statistical-access.mjs';

const key='descriptive-statistics';
const skill={id:'s',tenantId:'t',key,version:1,status:'published',rules:{llm_forbidden:true},
 backend:{call:key,executorKey:key,lib:'research-methods-worker',operatorVersion:'descriptive-v1',runtime_state:'ready'}};
const row=(scopeKey,enabled=true)=>({tenantId:'t',skillId:'s',scopeKey,enabled,skill});
const agent={id:'a',tenantId:'t',type:'research',status:'active',skills:[row('admin')],accesses:[],_count:{configs:0,skills:0}};
const check=(patch={})=>resolveStatistics([{...agent,...patch}],'t','operator',false,'admin');
test('readiness binds an active agent to its published deterministic worker and the actor',()=>{
 assert.deepEqual(check(),{status:'available',agentId:'a',skillId:'s',version:1,addAgent:true,addSkill:true});
 assert.equal(check({accesses:[row('*')],skills:[row('*')]}).status,'ready');
 assert.equal(check({accesses:[row('operator')]}).addAgent,false);
 assert.equal(check({skills:[row('*')]}).addSkill,false);
 for(const patch of [{tenantId:'other'},{type:'other'},{status:'disabled'},{skills:[row('another')]},
  {_count:{configs:1,skills:0}},{_count:{configs:0,skills:1}},{skills:[{...row('*'),skill:{...skill,rules:{}}}]}]){
  assert.equal(check(patch).status,'unavailable');
 }
 assert.equal(resolveStatistics([agent,{...agent,id:'b'}],'t','operator',false,'admin').status,'unavailable');
});
test('explicit denials win over wildcards and are never converted into grants',()=>{
 for(const name of ['skills','accesses']){
  const patch={skills:[row('*')],accesses:[row('*')],[name]:[row('*'),row('operator',false)]};
  assert.equal(check(patch).status,'unavailable');
  patch[name]=[row('*',false),row('operator')];
  assert.equal(check(patch).status,'ready');
 }
 assert.equal(resolveStatistics([agent],'t','admin',true).status,'ready');
 assert.equal(resolveStatistics([agent],'t','other-admin',true).status,'unavailable');
});
