import test from 'node:test';
import assert from 'node:assert/strict';
import {calibrationVariables} from '../../src/feature-pairs.js';
import {setVisitPair,withFeatureSetup} from '../../src/analysis-readiness.js';
import {createVisitsService} from './visits.mjs';
import {featureCaptureStatus,checkPairedIngest,checkFeatureMedia} from './feature-capture.mjs';

const scope={tenantId:'t',studyGroupId:'g',researchProjectId:'p'};
const ctx={tenantId:'t',studyGroupId:'g',executionProjectId:'p'};
const user={tenantId:'t',accountId:'collector',authVersion:3};
const followup={id:'visit',protocolVersionId:'pv',visitPlan:{id:'V4'}};
const legacy=setVisitPair(['BASELINE','V2','V4'].map((code,i)=>({id:code,code,sequence:i+1,requirements:[]})),'V4');
const setup={collectorId:'collector',reviewerId:'reviewer',variables:calibrationVariables()};
const plans=withFeatureSetup(legacy,setup);
const original={source:{modality:'tongue',inspection:{width:128,height:128}},
 target:{protocol:{id:'pv'},visit:{id:'visit',visitPlanId:'V4'},subject:{id:'participant'}}};
function database(visits=plans){
 return {
  visitPlan:{findMany:async({where})=>{assert.deepEqual(where,{...scope,protocolVersionId:'pv'});return visits;}},
  researchProject:{findFirst:async()=>({id:'p'})},tenantFeatureEntitlement:{findFirst:async()=>({})},
  account:{findMany:async()=>['collector','reviewer'].map(id=>({id,displayName:id,role:'tenant_admin',isTenantAdmin:true}))},
  agentConfig:{findFirst:async()=>({tools:['file.read']})},agentAccess:{findMany:async()=>[{scopeKey:'*',enabled:true}]},
  $queryRaw:async()=>[],modalityFile:{findFirst:async()=>null},auditLog:{createMany:async()=>({count:1})}
 };
}
const rejected=reason=>e=>e.status===409&&e.code==='FEATURE_CAPTURE_'+reason&&e.message.includes('请');

test('follow-up uses the enrolled baseline setup, hides identities, leaves other visits and old plans unchanged',async()=>{
 const status=await featureCaptureStatus(database(),user,scope,followup);
 assert.equal(status.assigned,true);
 assert.equal(status.tongue.width,128);
 assert.equal(status.eeg.minSamples,256);
 assert.equal(status.audio.bits,16);
 assert(!JSON.stringify(status).includes('reviewer'));
 assert.deepEqual(await featureCaptureStatus(database(),{...user,accountId:'other'},scope,followup),{assigned:false});
 assert.equal(await featureCaptureStatus(database(),user,scope,{...followup,visitPlan:{id:'V2'}}),undefined);
 assert.equal(await featureCaptureStatus(database(legacy),user,scope,followup),undefined);
 await checkPairedIngest(database(legacy),user,ctx,original,'jpg');
 await checkPairedIngest(database(),user,ctx,{...original,target:{...original.target,visit:{id:'other',visitPlanId:'V2'}}},'jpg');
 await assert.rejects(checkPairedIngest(database(withFeatureSetup(legacy,{})),user,ctx,original,'png'),rejected('SETUP'));
});

test('ingest rechecks the pair, uploader, visit and live approval authority before commit',async()=>{
 const tx=database();
 await checkPairedIngest(tx,user,ctx,original,'png');
 await assert.rejects(checkPairedIngest(tx,user,ctx,{...original,target:{...original.target,visit:null}},'png'),rejected('VISIT'));
 await assert.rejects(checkPairedIngest(tx,{...user,accountId:'other'},ctx,original,'png'),rejected('ASSIGNEE'));
 const people=await tx.account.findMany();
 tx.account.findMany=async()=>people.slice(0,1);
 await assert.rejects(checkPairedIngest(tx,user,ctx,original,'png',true),rejected('PERSONNEL'));
 tx.account.findMany=async()=>people;
 tx.agentAccess.findMany=async()=>[];
 await assert.rejects(checkPairedIngest(tx,user,ctx,original,'png',true),rejected('PERSONNEL'));
});

test('different uploads contend on one visit and modality slot, checked after locking',async()=>{
 const tx=database(),events=[];
 tx.$queryRaw=async()=>events.push('lock');
 tx.modalityFile.findFirst=async({where})=>{
  events.push('check');
  assert.deepEqual(where,{tenantId:'t',subjectId:'participant',subjectVisitId:'visit',kind:'raw',modality:'tongue',deletedAt:null});
  return {id:'duplicate'};
 };
 await assert.rejects(checkPairedIngest(tx,user,ctx,original,'png',true),rejected('DUPLICATE'));
 assert.deepEqual(events,['lock','check']);
});

test('archiving checks detected formats, exact metadata and full analysis window including offset',()=>{
 for(const [kind,extension,facts,errors] of [
  ['tongue','png',{width:128,height:128},[{width:129},{height:120}]],
  ['audio','wav',{sampleRateHz:16000,bitDepth:16,channels:1,durationSeconds:1602/16000},
   [{sampleRateHz:44100},{bitDepth:24},{channels:2},{durationSeconds:1601/16000},{durationSeconds:undefined}]],
  ['eeg','eeglab',{matVersion:'v5',sampleRateHz:256,epochCount:1,samplesPerEpoch:258},
   [{matVersion:'v7.3'},{sampleRateHz:128},{epochCount:2},{samplesPerEpoch:257},{samplesPerEpoch:undefined}]]
 ]){
  const variable=calibrationVariables()[kind];
  if(kind!=='tongue')variable.selection.start=2;
  checkFeatureMedia(kind,extension,facts,variable);
  const reason=rejected(kind.toUpperCase());
  assert.throws(()=>checkFeatureMedia(kind,'other',facts,variable),reason);
  for(const patch of errors)assert.throws(()=>checkFeatureMedia(kind,extension,{...facts,...patch},variable),reason);
 }
});

test('start refuses revoked approvals but replays an existing successful command exactly once',async()=>{
 const tx=database(),people=await tx.account.findMany();
 let saved,starts=0;
 const api=createVisitsService({
  studies:{withResearchStudyTransaction:async(_user,_study,_op,fn)=>fn(tx,ctx)},
  core:{authorize:async()=>{},read:async()=>followup,start:async()=>starts++},
  receipts:{getReceipt:async(_tx,_user,key)=>key==='first-key'?saved:undefined,saveReceipt:async(_tx,_user,data)=>{saved={request_hash:data.hash,action:data.action,target_id:data.target,result:data.result};}}
 });
 const start=requestKey=>api.command(user,'study','visit','start',{requestKey,expectedVersion:0});
 const result=await start('first-key');
 tx.account.findMany=async()=>people.slice(0,1);
 assert.deepEqual((await api.read(user,'study','visit')).visit.featureCapture,{issue:'personnel'});
 assert.deepEqual(await start('first-key'),result);
 await assert.rejects(start('second-key'),rejected('PERSONNEL'));
 assert.equal(starts,1);
});

test('baseline capture projection preserves obligations without exposing the private personnel binding',async()=>{
 const tx=database();
 tx.subjectVisit={};
 tx.modalityFile.findMany=async()=>[];
 const baseline={...followup,subject:{id:'person'},version:1,status:'planned',capabilities:{canComplete:false},
  visitPlan:{...plans[0],requirements:plans[0].requirements.map(q=>({...q,id:q.code}))}};
 const api=createVisitsService({
  studies:{withResearchStudyTransaction:async(_user,_study,_op,fn)=>fn(tx,ctx)},
  core:{read:async()=>baseline,list:async()=>({items:[baseline]})}
 });
 const detail=(await api.read(user,'study','visit')).visit;
 assert.equal(detail.featureCapture.assigned,true);
 assert.equal(detail.originals.RAW_TONGUE,'missing');
 const other={...user,accountId:'other'};
 for(const value of [detail,(await api.list(other,'study')).items[0],(await api.read(other,'study','visit')).visit]){
  assert.equal(value.visitPlan.requirements[0].config.pairRole,'baseline');
  assert(!JSON.stringify(value).includes('reviewerId'));
  assert(!JSON.stringify(value).includes('collectorId'));
 }
 assert.equal(baseline.visitPlan.requirements[0].config.featureSetup,setup);
});
