import test from 'node:test';
import assert from 'node:assert/strict';
import {createFileLinksService} from './file-links.mjs';
const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'},ctx={...scope,executionProjectId:'project'},user={tenantId:'tenant',accountId:'actor',authVersion:1};
function setup({scheduleState,authorizeUpload,uploadConfigured=false,canReadFeatureValues,fixedSource=false,featureValue=0,taskStatus='complete'}={}){
 const calls=[],visit={id:'visit',subjectId:'subject',enrollmentId:'enrollment',protocolVersionId:'protocol'},enrollment={id:'enrollment',subjectId:'subject',protocolVersionId:'protocol',status:'enrolled'};
 const tx={$queryRaw:async()=>[],subjectVisit:{findFirst:async({select})=>({...visit,...(select.scheduleState?{scheduleState}:{} )})},studyEnrollment:{findFirst:async()=>enrollment},modalityFile:{findMany:async({where})=>{assert.equal(where.subjectVisitId,'visit');return [{id:'file',subjectId:'subject',subjectVisitId:'visit',modality:'eye',kind:'raw',status:'uploaded',filename:'synthetic.csv',createdAt:new Date('2026-01-01')}] }},processingTask:{count:async()=>1,findMany:async({where})=>{assert.deepEqual(where.modalityFileId.in,['file']);return [{id:'task',modalityFileId:'file',subjectId:'subject',status:'complete',skillKey:'example',updatedAt:new Date('2026-01-02')}] }},feature:{findMany:async({where})=>{assert.deepEqual(where.sourceProcessingTaskId.in,['task']);return [{id:'feature',sourceModalityFileId:'file',sourceProcessingTaskId:'task',featureKey:'test',modality:'eye'}]},count:async({where})=>where.OR?2:1}};
 if(fixedSource){const previous=tx.modalityFile.findMany;tx.modalityFile.findMany=async q=>(await previous(q)).map(f=>({...f,storageKey:'private',meta:{sha256:'a'.repeat(64),storageVerifiedSha256:'a'.repeat(64)}}));}
 tx.processingTask.findFirst=async()=>({id:'task',modalityFileId:'file',subjectId:'subject',status:'complete',skillKey:'example',updatedAt:new Date('2026-01-02')});
 const previousTasks=tx.processingTask.findMany;tx.processingTask.findMany=async q=>(await previousTasks(q)).map(t=>({...t,status:taskStatus}));
 const previousFeature=tx.feature.findMany;tx.feature.findMany=async q=>(await previousFeature(q)).map(f=>({...f,value:featureValue,unit:'ms',sourcePipeline:'deterministic',extractionVersion:'1'}));
 const studies={withResearchStudyTransaction:async(_u,_s,_p,fn)=>fn(tx,ctx)},core={authorizeUpload,uploadConfigured,canReadFeatureValues,readVisit:async()=>calls.push('read'),lockBinding:async(_tx,_s,b)=>{calls.push('lock');assert.equal(b.requireCurrentConsent,true)}};
 return {api:createFileLinksService({studies,core,cursorSecret:'secret'.repeat(8)}),calls};
}
test('visit file provenance uses explicit parents and does not expose feature values',async()=>{const {api,calls}=setup();const result=await api.list(user,'study','visit',{});assert.deepEqual(calls,['read','lock']);assert.equal(result.items[0].tasks[0].features[0].id,'feature');assert.equal(result.items[0].taskCount,1);assert.equal(result.items[0].tasksNextCursor,null);assert.equal(result.items[0].tasks[0].featureCount,1);assert.equal(result.items[0].tasks[0].featuresNextCursor,null);assert.equal(result.unassignedFeatureCount,2);assert.equal('value' in result.items[0].tasks[0].features[0],false);assert.equal(result.items[0].status,'uploaded');});
test('invalid visit or page inputs fail before entering transaction',async()=>{const {api}=setup();await assert.rejects(api.list(user,'study','bad id',{}));await assert.rejects(api.list(user,'study','visit',{extra:'x'}));});
test('feature values require current explicit data capability and fixed source on every read',async()=>{
 let allowed=true,checks=0;const {api}=setup({fixedSource:true,canReadFeatureValues:async()=>{checks++;return allowed;}});
 const yes=await api.list(user,'study','visit');assert.equal(yes.capabilities.canReadFeatureValues,true);const feature=yes.items[0].tasks[0].features[0];assert.equal(feature.value,0);assert.equal(feature.unit,'ms');assert.equal(feature.sourcePipeline,'deterministic');assert(feature.sourceRef);
 allowed=false;const no=await api.listFeatures(user,'study','visit','file','task').catch(e=>{throw e;});assert.equal(no.capabilities.canReadFeatureValues,false);assert.equal('value'in no.items[0],false);assert.deepEqual(no.items[0].sourceRef,feature.sourceRef);assert.equal(checks,2);
 const unfixed=await setup({canReadFeatureValues:async()=>true}).api.list(user,'study','visit');assert.equal('value'in unfixed.items[0].tasks[0].features[0],false);
});
test('uncompleted processing stays provenance-only and missing or invalid numeric results are distinguished',async()=>{
 const pending=await setup({fixedSource:true,taskStatus:'needs_review',canReadFeatureValues:async()=>true}).api.list(user,'study','visit');assert.equal('value'in pending.items[0].tasks[0].features[0],false);
 for(const value of [null,NaN]){const r=await setup({fixedSource:true,featureValue:value,canReadFeatureValues:async()=>true}).api.list(user,'study','visit'),f=r.items[0].tasks[0].features[0];assert.equal(f.value,null);assert.equal(f.valueStatus,value===null?undefined:'invalid');}
});
test('file upload capability uses current upload authority and actual service configuration',async()=>{let checked=0;const yes=await setup({uploadConfigured:true,authorizeUpload:async(_tx,u,s)=>{checked++;assert.equal(u,user);assert.deepEqual(s,scope);}}).api.list(user,'study','visit');assert.equal(checked,1);assert.equal(yes.capabilities.canUploadPreprocessed,true);assert.equal(yes.preprocessedUploadStatus,'available');const no=await setup({uploadConfigured:true,authorizeUpload:async()=>{throw Object.assign(Error('denied'),{status:403});}}).api.list(user,'study','visit');assert.equal(no.capabilities.canUploadPreprocessed,false);assert.equal(no.items.length,1);const missing=await setup().api.list(user,'study','visit');assert.equal(missing.preprocessedUploadStatus,'unavailable');assert.equal(missing.capabilities.canUploadPreprocessed,false);await assert.rejects(()=>setup({uploadConfigured:true,authorizeUpload:async()=>{throw Object.assign(Error('broken'),{status:503});}}).api.list(user,'study','visit'),e=>e.status===503);});
test('P10: current anchor schedule only disables new uploads, preserving the file sources and available service',async()=>{
 for(const scheduleState of ['pending_anchor','scheduled']){
  const {api}=setup({scheduleState,fixedSource:true,uploadConfigured:true,authorizeUpload:async()=>{},canReadFeatureValues:async()=>true});
  const result=await api.list(user,'study','visit');
  assert.equal(result.preprocessedUploadStatus,'available');
  assert.equal(result.capabilities.canUploadPreprocessed,scheduleState!=='pending_anchor');
  assert.equal(result.items[0].tasks[0].features[0].value,0);assert.ok(result.items[0].sourceRef);
 }
});
