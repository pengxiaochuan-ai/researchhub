import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchFormAdapter} from '../research-capture/form-core-adapter.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createCrfReviews,decisionInput} from './crf-reviews.mjs';
import {validateProtocolReferences} from './protocols.mjs';

const {policy}=createResearchFormAdapter(runtimeDependencies());
const person=accountId=>({tenantId:'tenant',accountId,authVersion:1,role:'tenant_admin',isTenantAdmin:true});
const author=person('author'),other=person('reviewer');
const ctx={tenantId:'tenant',studyGroupId:'group',executionProjectId:'exec',studyId:'study',studyTitle:'合成研究'};
const proof={studyGroupId:'group',researchProjectId:'private',planId:'private-plan',version:2,revisionNo:1};
const selection={outcomeKey:'main',fieldKey:'measure',visitKey:'baseline'};
const config=()=>({
 label:'private',notes:'private',visits:[{key:'baseline',order:1,name:'基线',targetDayOffset:0,windowBeforeDays:0,windowAfterDays:0}],
 outcomes:[{key:'main',label:'观察',definition:'原始观察值',unit:'次'}],
 form:{key:'assessment',name:'观察表',schema:{schemaVersion:'form-schema.v1',fields:[{key:'measure',label:'原始值',type:'integer',required:true}]}},
 mappings:[{...selection,visitKeys:['baseline'],unit:'次'}].map(({visitKey,...m})=>m),
 missingStates:['missing','not_measured','not_applicable']
});
const denied=()=>{throw Object.assign(Error('revoked'),{status:403});};
async function setup(){
 const state={version:2,source:config(),audit:[],writes:[],scope:null};
 function material(name){return {create:async({data})=>{
  assert.equal(state.scope,'reviewer');assert.equal(data.createdBy,'reviewer');
  state.writes.push(name);return {id:name};
 }};}
 const tx={
  tenantFeatureEntitlement:{findFirst:async()=>true},
  studyGroupMembership:{findFirst:async()=>null},researchProjectMembership:{findFirst:async()=>null},
  account:{findFirst:async({where})=>where.id==='ordinary'?{role:'researcher'}:{id:where.id,...person(where.id)}},
  researchArtifact:{findFirst:async({where,select})=>{
   assert.equal(state.scope,'author');assert.equal(where.ownerAccountId,'author');assert.deepEqual(select,{currentVersionNo:true});
   return {currentVersionNo:state.version};
  }},
  auditLog:{createMany:async({data})=>state.audit.push(data.action)},
  formVersion:material('form'),formTemplate:material('template'),outcomeDefinition:material('outcome'),
  async $queryRaw(q){
   if(q.join('').includes('pg_advisory_xact_lock'))return [];
   assert.match(q.join(''),/FROM rh_research.operation s/);
   return state.row?[structuredClone(state.row)]:[];
  },
  async $executeRaw(q,...args){
   if(q.join('').includes('set_config')){state.scope=args[1];return;}
   const [id,,actor_id,,hash,action,target,json]=args;
   const result=JSON.parse(json);
   if(action==='crf.submit'){
    assert(!state.row);state.row={id,actor_id,result};
   }else{
    assert.equal(target,state.row.id);assert(!state.row.decision);
    Object.assign(state.row,{decision:result,reviewer:actor_id,decision_hash:hash});
   }
  }
 };
 const resolve=async studyId=>({...ctx,studyId});
 const current={tx,user:author,config:state.source,proof,resolve};
 const reviews=createCrfReviews({policy,studies:{
  withPreparationTransaction:(user,fn)=>fn(tx,user),
  resolveResearchStudyInTransaction:(_tx,_user,id)=>resolve(id)
 },readSource:async(_tx,user,saved,locked)=>{
  assert.deepEqual(saved,proof);assert.equal(user.accountId,'author');assert.equal(locked,true);
  state.scope='author';
  if(state.revoked)denied();
  return {config:state.source,resolve};
 }});
 const {item}=await reviews.submit(current,'study',selection);
 const publish={action:'publish',fingerprint:item.fingerprint};
 const decide=(user=other,input=publish)=>reviews.decide(user,'study',item.id,input);
 return {reviews,current,item,publish,decide,state};
}

test('one immutable submission, one independently audited publication, no private locator or repeat effects',async()=>{
 const {reviews,current,item,decide,state,publish}=await setup();
 assert.equal(item.canReview,false);assert.doesNotMatch(JSON.stringify(item),/private/);
 assert.deepEqual((await reviews.submit(current,'study',selection)).item,item);
 await assert.rejects(reviews.submit(current,'other',selection),{status:409});
 await assert.rejects(decide(author),{status:403});
 await assert.rejects(decide(person('ordinary')),{status:403});
 await assert.rejects(decide(other,{...publish,fingerprint:'0'.repeat(64)}),{status:409});
 await assert.rejects(reviews.detail(other,'other',item.id),{status:404});
 assert.deepEqual((await reviews.list(person('ordinary'),{status:'pending'})).items,[]);
 assert.equal((await reviews.detail(other,'study',item.id)).item.canReview,true);
 const saved=await decide();
 assert.equal(saved.item.status,'published');
 assert.deepEqual(await decide(),saved);
 await assert.rejects(decide(person('third')),{status:409});
 await assert.rejects(decide(other,{...publish,action:'return',reason:'更改'}),{status:409});
 assert.deepEqual(state.audit,['researchhub.crf.submit','researchhub.crf.publish']);
 assert.deepEqual(state.writes,['template','form','outcome']);
 assert.deepEqual((await reviews.forAuthor(current)).published,saved.item.published);
});
test('a return records its reason once and never creates fixed materials',async()=>{
 const {decide,publish,state,reviews,current}=await setup();
 const input={...publish,action:'return',reason:'  请核对单位  '};
 const saved=await decide(other,input);
 assert.deepEqual(await decide(other,input),saved);
 assert.equal((await reviews.forAuthor(current)).reason,'请核对单位');
 await assert.rejects(decide(),{status:409});
 assert.deepEqual(state.audit,['researchhub.crf.submit','researchhub.crf.return']);
 assert.deepEqual(state.writes,[]);
});
test('stale, altered, revoked or tampered sources cannot publish, and reviewer scope is restored',async()=>{
 for(const alter of [s=>s.version++,s=>s.source.form.name='新观测表',s=>s.revoked=true,s=>s.row.result.snapshot.outcome.unit='分']){
  const {state,decide}=await setup();alter(state);
  await assert.rejects(decide(),{status:409});
  assert.equal(state.scope,'reviewer');
  assert.deepEqual(state.writes,[]);assert.deepEqual(state.audit,['researchhub.crf.submit']);
 }
});
test('decision input never accepts a replacement definition or an implicit decision',()=>{
 const ok={action:'publish',fingerprint:'a'.repeat(64)};
 for(const patch of [{action:'approve'},{action:'return',reason:'  '},{action:'return',reason:'a'.repeat(501)},
  {reason:'x'},{formVersionId:'another'},{snapshot:{}},{fingerprint:'xyz'}]){
  assert.throws(()=>decisionInput({...ok,...patch}),{status:400});
 }
});
test('formal protocol refuses a different version, duplicate field, changed role or swapped form',async()=>{
 const suffix='a'.repeat(40);
 const forms=['f','g'].map((id,i)=>({id,templateId:id,template:{key:i?'other':'crf_'+suffix,name:id},
  versionNumber:1,status:'locked',schema:config().form.schema}));
 const outcome={id:'o',key:'crf_primary_'+suffix,versionNumber:1,dataFieldKey:'measure',timepointCode:'BASELINE'};
 const tx={formVersion:{findMany:async()=>forms},scaleVersion:{findMany:async()=>[]},outcomeDefinition:{findMany:async()=>[outcome]}};
 const check=(ids,secondary=false)=>{
  const entries=[{outcomeDefinitionId:'o',versionNumber:1}];
  return validateProtocolReferences(tx,ctx,{primaryOutcomes:secondary?[]:entries,secondaryOutcomes:secondary?entries:[],
   visitPlans:[{code:'BASELINE',requirements:ids.map(id=>({kind:'form_response',config:{formVersionId:id}}))}]});
 };
 await check(['f']);
 for(const ids of [[],['g'],['f','g']])await assert.rejects(check(ids),{code:'CRF_REFERENCE_MISMATCH'});
 await assert.rejects(check(['f'],true),{code:'CRF_REFERENCE_MISMATCH'});
 forms[0].versionNumber=2;
 await assert.rejects(check(['f']),{code:'CRF_REFERENCE_MISMATCH'});
});
