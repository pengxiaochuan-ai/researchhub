import assert from 'node:assert/strict';
import test from 'node:test';
import {featureFlowParameters} from '../server/research-analysis/feature-flow-fixture.mjs';
import {validateFeatureCommand} from '../server/research-analysis/feature-flow-contract.mjs';
import {features,kinds,blankVariables,calibrationVariables,checkProposal,validFeatureView,featureActions,validFeatureMarker,confirmsFeatureAction} from '../src/feature-pairs.js';

const scope={studyId:'study',accountId:'researcher'};
const data=()=>({...scope,protocolVersionId:'proto',visits:[{code:'BASELINE',name:'基线'},{code:'RECHECK',name:'复查'}],subjects:[{id:'s',code:'01'}],plans:[],canSubmit:true});
const definition=()=>({subjectIds:['s'],visits:['BASELINE','RECHECK'],variables:calibrationVariables()});

test('06.4 explicit synthetic example agrees with the submitted approval contract and source files',()=>{
 const d=definition(),calibration=featureFlowParameters();
 for(const k of kinds){
  assert.deepEqual(d.variables[k],{conditions:calibration.conditions[k],selection:calibration.selection[k]});
 }
 assert.equal(checkProposal(d,data()),null);
 validateFeatureCommand({action:'submit',requestKey:'test-request-for-feature-review',definition:d,protocolVersionId:'proto',reason:'申请本轮校准'});
 assert.ok(checkProposal({...d,variables:blankVariables()},data()));
 assert.ok(checkProposal({...d,subjectIds:['another']},data()));
 assert.ok(checkProposal({...d,visits:[...d.visits].reverse()},data()));
 d.variables.tongue.selection={x:0,y:0,width:128,height:128};
 assert.match(checkProposal(d,data()).message,/整张/);
 d.variables=calibrationVariables();d.variables.audio.conditions.maxRelativeDifference=1;
 assert.match(checkProposal(d,data()).message,/相对差异/);
 d.variables=calibrationVariables();d.variables.eeg.selection.start=-1;
 assert.match(checkProposal(d,data()).message,/起始/);
});

test('parameter bounds agree with server admission for oversize images, short segments and excessive frequency windows',()=>{
 for(const [kind,change] of [
  ['tongue',{width:126000}],['audio',{samples:100}],['audio',{samples:999999}],['eeg',{samples:25600}],
  ['eeg',{sampleRateHz:2000000}],['eeg',{samples:1000001}]
 ]){
  const d=definition();Object.assign(d.variables[kind].conditions,change);
  assert.ok(checkProposal(d,data()),kind+JSON.stringify(change));
  assert.throws(()=>validateFeatureCommand({action:'submit',requestKey:'feature-input-bounds',definition:d,protocolVersionId:'proto',reason:'核对条件'}));
 }
});

function paired(){
 const d=definition(),vars={},counts={},row={row:1};
 for(const k of kinds){
  vars[k]={operator:features[k].operator,unit:features[k].unit};
  counts[k]={total:1,paired:1,failed:0,missing_file:0,missing_visit:0,incomparable:0};
  row[k]={status:'paired',baseline:2,followUp:1,difference:-1};
 }
 return {...data(),plans:[{id:'p',version:5,status:'paired',reason:'仅合成校准',actions:[],own:true,definition:d,inventory:[],
 projection:{schema:'feature-pair-check-v1',variables:vars,visits:d.visits,results:[row],counts,complete:1}}]};
}

test('07.2 rejects actor and study mismatches, altered units, row order, differences, denominators and stale results',()=>{
 const v=paired();assert(validFeatureView(v,scope));
 for(const key of ['studyId','accountId'])assert(!validFeatureView({...v,[key]:'other'},scope));
 for(const mutate of [p=>p.status='stale',p=>p.projection.complete=0,p=>p.projection.variables.eeg.unit='Hz',
  p=>p.projection.results[0].audio.difference=0,p=>p.projection.results[0].row=2,p=>p.projection.counts.audio.total=3]){
  const value=paired();mutate(value.plans[0]);assert(!validFeatureView(value,scope));
 }
});
test('review codes must match the roster and can be omitted only for a compatible ordinal display',()=>{
 const v=paired(),p=v.plans[0];
 p.own=false;delete p.projection;v.subjects=[];v.canSubmit=false;
 assert(validFeatureView(v,scope));
 p.subjectCodes=['01'];assert(validFeatureView(v,scope));
 for(const bad of [null,[],[''],['01','02'],[null],[{}]]){
  p.subjectCodes=bad;assert(!validFeatureView(v,scope));
 }
 p.definition.subjectIds.push('s2');
 p.subjectCodes=['01','01'];assert(!validFeatureView(v,scope));
});

test('feature actions require a current role, matching plan state and explicit server permission',()=>{
 const p={status:'submitted',actions:['submit','approve','pair']};
 assert.deepEqual(featureActions({...p,own:true}),[]);
 assert.deepEqual(featureActions({...p,own:false}),['approve']);
 assert.deepEqual(featureActions({...p,own:true,status:'released'}),['pair']);
 assert.deepEqual(featureActions({...p,own:false,status:'released'}),[]);
 assert.deepEqual(featureActions({...p,own:true,status:'stale'}),[]);
});
test('06.4/07.2 pending markers disclose no selections or results and bind an exact operation receipt',()=>{
 const m={...scope,requestKey:'case-key',action:'pair',planId:'p',version:4};
 assert(validFeatureMarker(m,scope));assert(!validFeatureMarker({...m,reason:'private'},scope));
 assert(!validFeatureMarker(m,{...scope,accountId:'other'}));
 const v={...paired(),receipt:{action:'pair',requestKey:'case-key',planId:'p',version:5}};
 assert(confirmsFeatureAction(v,m));
 for(const change of [{planId:'other'},{action:'approve'},{requestKey:'other'},{version:4}]){
  assert(!confirmsFeatureAction({...v,receipt:{...v.receipt,...change}},m));
 }
});

test('the proposal cannot combine visits from different people or different modalities, and rejection remains available',()=>{
 const v=data(),d=definition();
 v.fixedPair=true;
 v.subjects=[{id:'s',code:'01',slots:[{code:'BASELINE',modality:'eeg'},{code:'RECHECK',modality:'audio'}]},
  {id:'s2',code:'02',slots:[{code:'RECHECK',modality:'eeg'}]}];
 d.subjectIds.push('s2');
 assert.ok(validFeatureView(v,scope));
 assert.equal(checkProposal(d,v).field,'subjects');
 v.subjects[1].slots.push({code:'BASELINE',modality:'eeg'});
 assert.equal(checkProposal(d,v),null);
 assert.equal(checkProposal({...d,subjectIds:['s']},v).field,'subjects');
 assert.equal(checkProposal({...d,visits:['BASELINE','V2']},v).field,'visits');
 assert.deepEqual(featureActions({status:'extracted',own:false,noMeasuredPair:true,actions:['release','reject']}),['reject']);
});

test('approved variables remain read-only across refresh and recovery, with no approval role fallback',()=>{
 const d=definition();
 const v={...data(),fixedPair:true,subjects:[{id:'s',code:'01',slots:d.visits.map(code=>({code,modality:'eeg'}))}],
  featureAssignment:'collector',fixedVariables:calibrationVariables()};
 assert.equal(validFeatureView(v,scope),true);
 assert.equal(checkProposal(d,v),null);
 d.variables.eeg.conditions.leadId='other';
 assert.match(checkProposal(d,v).message,/与方案不一致/);
 assert.equal(validFeatureView({...v,fixedVariables:undefined},scope),false);
 assert.equal(validFeatureView({...v,fixedVariables:blankVariables()},scope),false);
 for(const featureAssignment of ['reviewer','other','blocked']){
  const restricted={...v,featureAssignment,canSubmit:false,fixedVariables:undefined};
  assert(validFeatureView(restricted,scope));
  assert(!validFeatureView({...restricted,canSubmit:true},scope));
  assert(!validFeatureView({...restricted,fixedVariables:v.fixedVariables},scope));
  assert(checkProposal(definition(),restricted));
 }
});
