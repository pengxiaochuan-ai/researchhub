import test from 'node:test';
import assert from 'node:assert/strict';
import {readGuideAnalysisAlerts} from './guide-analysis-alerts.mjs';

const principal={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project',accountId:'actor',authVersion:1,role:'researcher',isTenantAdmin:false};
const ctx={tenantId:'tenant',studyGroupId:'group',executionProjectId:'project',studyId:'study',capabilities:{canRead:true},workflowCapabilities:{canReadAnalysis:true}};
const plan={plan:'plan',review:'approval',decision:'approved',snapshot:'privateSnapshot',schema:'t15-synthetic-plan-v1',subjects:2,variables:1};
const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
const correct={basis:{type:'study-analysis-snapshot',studyId:'study',planId:plan.plan,planReviewId:plan.review,snapshotId:plan.snapshot,protocolVersionId:'v3'},
 manifest:{studyId:'study',scope,schemaVersion:'t15-formal-projection-v1',protocolVersionId:'v3',rowCount:2}};
function fixture(rows,verify=()=>correct){
 const calls=[];
 const skill={status:'published',tenantId:'tenant',key:'descriptive-statistics',backend:{lib:'research-methods-worker',call:'descriptive-statistics',executorKey:'descriptive-statistics',runtime_state:'ready',operatorVersion:'descriptive-v1'},rules:{llm_forbidden:true}};
 const db={
  $queryRaw:async (sql,...args)=>{calls.push('query');assert.match(sql.join('?'),/protocol_version_id\s*=/);assert.match(sql.join('?'),/review_id\s*=\s*r\.id/);for(const v of ['tenant','group','project','study','v3'])assert.ok(args.includes(v));return rows;},
  studyGroupMembership:{findFirst:async()=>({role:{buttonPermissions:['data.analyze']}})},
  tenantFeatureEntitlement:{findFirst:async()=>({featureKey:'research_methods_worker'})},
  agent:{findMany:async()=>[{tenantId:'tenant',type:'research',status:'active',accesses:[{scopeKey:'actor',enabled:true}],skills:[{skill,skillId:'skill',scopeKey:'actor',tenantId:'tenant',enabled:true}]}]},
 };
 const options={protocolVersionId:'v3',summary:{total:8,completed:3},load:(file,name)=>name==='authorizeFormalResponse'?async()=>principal:async()=>{},
  getAgentAnalysis:()=>({analysis:{async assertCurrent(tx,u,s,id,snapshot,phase){
   calls.push(snapshot);assert.equal(tx,db);assert.deepEqual(u,principal);assert.deepEqual(s,scope);assert.equal(id,'study');assert.equal(phase,'snapshot');return verify();
  }}})};
 const read=async(user=principal,context=ctx)=>{
  const result=await readGuideAnalysisAlerts(db,user,context,options);
  assert.deepEqual(Object.keys(result).sort(),['message','state']);
  assert.doesNotMatch(result.message,/privateSnapshot|tenant|clinical|secret|actor/);
  return result;
 };
 return {read,db,calls,options};
}
test('never query a different binding or an unauthorized study',async()=>{
 const {read,calls,db}=fixture([plan]);
 assert.equal((await read({...principal,researchProjectId:'other'})).state,'unknown');
 assert.equal((await read(principal,{...ctx,workflowCapabilities:{canReadAnalysis:false}})).state,'unknown');
 db.studyGroupMembership.findFirst=async()=>null;
 assert.equal((await read()).state,'unknown');
 assert.deepEqual(calls,[]);
});
test('distinguish missing plans, missing releases and reviewer action',async()=>{
 for(const [rows,state,pattern] of [
  [[], 'blocked',/分析计划/],[[{...plan,decision:null,snapshot:null}], 'review',/审核/],
  [[{...plan,snapshot:null}], 'blocked',/放行/],[[{...plan,decision:'revoked'}], 'blocked',/批准/],
  [[{...plan,schema:'full-study-simulation-v2'}],'check',/整研究|整课题/],
 ]){
  const result=await fixture(rows).read();
  assert.equal(result.state,state);assert.match(result.message,pattern);
 }
});
test('current source, approval, scope and statistical tool are necessary for readiness',async()=>{
 const {read,calls,db}=fixture([plan]);
 assert.equal((await read()).state,'ready');assert.deepEqual(calls,['query',plan.snapshot]);
 db.agent.findMany=async()=>[];
 assert.equal((await read()).state,'blocked');
 const stale=await fixture([plan],()=>{throw Object.assign(Error('clinical secret'),{code:'ANALYSIS_BASIS_STALE',status:409})}).read();
 assert.equal(stale.state,'blocked');assert.match(stale.message,/重新/);
 for(const verify of [()=>({...correct,basis:{...correct.basis,protocolVersionId:'v1'}}),()=>({...correct,manifest:{...correct.manifest,scope:{...scope,tenantId:'other'}}}),()=>{throw Error('secret')}]){
  assert.equal((await fixture([plan],verify).read()).state,'unknown');
 }
});
test('mixed plans do not turn one release into global approval or a stale release into a global blocker',async()=>{
 const rows=[plan,{...plan,plan:'other',snapshot:null}];
 const {read,calls}=fixture(rows);
 const result=await read();assert.equal(result.state,'check');assert.match(result.message,/放行/);assert.equal(calls.length,2);
 const mixed=await fixture(rows,()=>{throw Object.assign(Error(),{code:'ANALYSIS_BASIS_STALE',status:409})}).read();
 assert.equal(mixed.state,'check');assert.match(mixed.message,/最近一份.*未通过核验.*其他计划/);
 const large=fixture([{...plan,subjects:100}]);assert.equal((await large.read()).state,'check');assert.deepEqual(large.calls,['query']);
});
test('only validated business conflicts become specific advice',async()=>{
 for(const [code,pattern] of [
  ['ANALYSIS_BASELINE_UNAVAILABLE',/基线访视/],['ANALYSIS_FIELD_MAPPING_INVALID',/计分字段/],
  ['ANALYSIS_ENROLLMENT_UNAVAILABLE',/入组状态/],['ANALYSIS_SOURCE_NOT_REVIEWED',/审阅/],
  ['ANALYSIS_RAW_SOURCE_UNAVAILABLE',/原件归档/],['ANALYSIS_PAIR_INVALID',/配对/],
 ]){
  const failed=status=>fixture([plan],()=>{throw Object.assign(Error('secret'),{code,status})}).read();
  const issue=await failed(409);
  assert.equal(issue.state,'blocked');assert.match(issue.message,pattern);
  assert.equal((await failed(403)).state,'unknown');
 }
});
