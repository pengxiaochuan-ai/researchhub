import test from 'node:test';
import assert from 'node:assert/strict';
import {setVisitPair,rawRequirement} from '../../src/analysis-readiness.js';
import {calibrationVariables} from '../../src/feature-pairs.js';
import {featureVisits,hasFeaturePair,requireFeaturePair,featureAssignment,featureBinding} from './feature-readiness.mjs';
import {collectFeatureSources,currentProtocol} from './feature-flow-sources.mjs';
import {approval,releaseFeatures} from './feature-flow-measure.mjs';
import {requestHash} from '../research-studies/contract.mjs';

const plans=['BASELINE','V2','V3','V4'].map((code,i)=>({
 code,name:'第'+(i+1)+'次',sequence:i+1,required:true,allowRepeat:false,requirements:i===2?[rawRequirement('audio')]:[]
}));
const fixed=setVisitPair(plans,'V4');
test('only declared baseline and repeat survive the four-visit protocol, unmarked legacy plans retain choice',()=>{
 const result=featureVisits(fixed);
 assert.deepEqual(result.visits.map(v=>v.code),['BASELINE','V4']);
 assert.equal(result.fixedPair,true);
 assert.equal(result.visits[1].requirements,undefined);
 assert.deepEqual(featureVisits(plans).visits.map(v=>v.code),['BASELINE','V2','V3','V4']);
 for(const update of [
  p=>p[3].requirements.pop(),
  p=>p[0].requirements[0].config.pairRole='followup',
  p=>p[3].allowRepeat=true,
  p=>p[3].required=false,
  p=>p[0].code='V1'
 ]){
  const p=structuredClone(fixed);update(p);
  assert.throws(()=>featureVisits(p),{code:'FEATURE_VISIT_PAIR_INVALID'});
 }
});
test('forged middle-visit request cannot pass the transaction even if times are ordered',async()=>{
 const tx={studyProtocolVersion:{findMany:async()=>[{id:'p'}]},visitPlan:{findMany:async()=>fixed}};
 const ctx={tx,scope:{},core:{featureAuthority:{lockScope:async()=>{},approvedPolicy:async()=>{}}}};
 await assert.rejects(collectFeatureSources(ctx,{definition:{visits:['BASELINE','V3']},protocolVersionId:'p'}),{code:'FEATURE_STUDY_UNAVAILABLE'});
});

const definition={visits:['BASELINE','V4'],variables:calibrationVariables(),subjectIds:['1','2']};
const item=(code,overrides={})=>({row:1,modality:'tongue',qualityStatus:'passed',acquisition:{width:128,height:128},
 code,registrationId:code,...overrides});
test('same participant, modality, valid quality and compatible conditions are required, unmatched rows remain allowed',()=>{
 const match=item('V4');
 for(const other of [{row:2},{modality:'audio',acquisition:{sampleRateHz:16000,channels:1}},{acquisition:{width:144,height:128}},{qualityStatus:'alert'},{code:'BASELINE'}]){
  const plan={definition,inventory:[item('BASELINE'),{...match,...other}]};
  assert.throws(()=>requireFeaturePair(plan),{code:'FEATURE_NO_PAIR'});
  assert.ok(hasFeaturePair({...plan,inventory:[match,...plan.inventory]}));
 }
});
test('release requires two measured receipts from a single valid pair, including legitimate zero',()=>{
 const inventory=definition.visits.map(code=>item(code));
 const plan={inventory,definition};
 Object.assign(plan,approval(plan,'independent-approval'));
 const receipt={modality:'tongue',state:'measured',value:0};
 const measurements={BASELINE:receipt,V4:{modality:'tongue',state:'failed'}};
 assert.throws(()=>releaseFeatures({...plan,measurements,measurementHash:requestHash(measurements)},'release'),{code:'FEATURE_NO_PAIR'});
 assert.ok(hasFeaturePair({...plan,measurements:{BASELINE:receipt,V4:receipt}}));
});

const configured={collectorId:'op',reviewerId:'reviewer',variables:calibrationVariables()};
const roleFor=(accountId,issues=[])=>featureAssignment(configured,{accountId},issues);
test('designated collector alone inherits fixed parameters, authority conflicts fail closed',()=>{
 assert.deepEqual(roleFor('op'),{featureAssignment:'collector',fixedVariables:configured.variables});
 assert.deepEqual(roleFor('reviewer'),{featureAssignment:'reviewer'});
 assert.deepEqual(roleFor('other'),{featureAssignment:'other'});
 assert.deepEqual(roleFor('op',['pair_reviewer']),{featureAssignment:'blocked'});
 assert.deepEqual(featureAssignment({...configured,reviewerId:'op'},{accountId:'op'},[]),{featureAssignment:'blocked'});
 assert.deepEqual(featureAssignment(null,{accountId:'op'},[]),{});
});

test('feature evidence binds both personnel and all approved parameters, including during decode and release',()=>{
 const bind=(accountId,action,variables=configured.variables,ownerId='op',issues=[])=>featureBinding(
  {setup:configured,...roleFor(accountId,issues)},ownerId,variables,action);
 const forbidden={code:'FEATURE_AUTHORITY_REQUIRED'};
 for(const action of ['submit','approve','extract','release','pair']){
  const actor=['approve','release'].includes(action)?'reviewer':'op';
  const expected={setupHash:requestHash(configured)};
  assert.deepEqual(bind(actor,action),expected);
  assert.throws(()=>bind('other',action),forbidden);
  assert.throws(()=>bind(actor,action,configured.variables,'wrong-owner'),forbidden);
  assert.throws(()=>bind(actor,action,configured.variables,'op',['pair_collector']),forbidden);
  for(const alter of [x=>x.tongue.selection.x++,x=>x.audio.conditions.deviceId='changed',x=>x.eeg.conditions.leadId='Fz']){
   const v=structuredClone(configured.variables);
   alter(v);
   assert.throws(()=>bind(actor,action,v),{code:'FEATURE_SOURCE_CHANGED'});
  }
 }
 assert.deepEqual(featureBinding({setup:null},'legacy',configured.variables,'approve'),{});
});

test('invalid preparation metadata is not treated as an unbound historical plan',async()=>{
 for(const value of [false,{},null,{...configured,collectorId:'not a valid account'}]){
  const plans=structuredClone(fixed);
  plans[0].requirements[0].config.featureSetup=value;
  const tx={studyProtocolVersion:{findMany:async()=>[{id:'p'}]},visitPlan:{findMany:async()=>plans}};
  const ctx={tx,user:{accountId:'op'},scope:{},core:{featureAuthority:{lockScope:async()=>{},approvedPolicy:async()=>{}}}};
  assert.equal((await currentProtocol(ctx)).featureAssignment,'blocked');
  await assert.rejects(collectFeatureSources(ctx,{definition,protocolVersionId:'p'},null,'submit'),{code:'FEATURE_AUTHORITY_REQUIRED'});
 }
});
