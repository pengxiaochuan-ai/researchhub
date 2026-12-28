import test from 'node:test';
import assert from 'node:assert/strict';
import {visitOriginals} from './visit-originals.mjs';
import {rawRequirement} from '../../src/analysis-readiness.js';

const s={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
const hash='a'.repeat(64),base={...rawRequirement('tongue','baseline'),id:'original'};
const visit={id:'visit',subject:{id:'person'},status:'in_progress',enrollmentId:'enrollment',protocolVersionId:'protocol',
 visitPlan:{id:'plan',requirements:[base]},version:1,capabilities:{canComplete:true,canReverify:false}};
function fixture(){
 const file={id:'file1',tenantId:'tenant',subjectId:'person',subjectVisitId:'visit',deletedAt:null,kind:'raw',
  modality:'tongue',status:'needs_review',storageKey:'private-object',createdBy:'collector',
  meta:{source:'hub-session-tongue-image',sha256:hash,storageVerifiedSha256:hash,size:4,
   hubMediaIngest:{id:'registration',mediaId:'media',inspection:{classification:'valid',width:2,height:1}},
   hubTechnicalQuality:{state:'measured',version:'raw-technical-v1',sourceSha256:hash,registration:'registration',
    auditId:'measurement',values:{samples:2,red:42,green:59,blue:68,uniform:false},at:'2026-12-28T00:00:00Z'}}};
 const commit={target:'registration',action:'hub_media_ingest_committed',accountId:'collector',
  meta:{studyId:'study',sessionId:'private-session'}};
 const events=[commit,{...commit,id:'measurement',action:'hub_media_ingest_quality_recorded'}];
 const files=[file],others=[];
 const tx={subjectVisit:{},$queryRaw:async()=>[],modalityFile:{findMany:async({where})=>where.subjectVisitId==='visit'?files:others},
  auditLog:{findMany:async({where})=>{for(const k in s)assert.equal(where[k],s[k]);return events;}}};
 const metadata={'aisci-media-id':'media','aisci-account-id':'collector','aisci-session-id':'private-session','aisci-sha256':hash};
 const storage={statObject:async key=>{assert.equal(key,'private-object');return {size:4,metaData:metadata};}};
 const check=async(write=false,v=visit)=>(await visitOriginals(tx,s,'study',v,{storage,write,read:async()=>v})).visit;
 return {file,files,events,others,metadata,check};
}
test('accept only the storage-confirmed, project-audited raw original for this subject and visit',async()=>{
 const x=fixture(),current=await x.check();
 assert.equal(current.originals.original,'verified');
 assert.equal(current.capabilities.canComplete,true);
 assert.doesNotMatch(JSON.stringify(current),/private-object|private-session|measurement|registration/);
 for(const corrupt of [
  x=>x.files.pop(),x=>x.file.kind='preprocessed',x=>x.file.subjectId='other',x=>x.file.tenantId='other',
  x=>x.file.subjectVisitId='other',x=>x.file.deletedAt=new Date(),x=>x.file.storageKey=' ',x=>x.file.status='failed',
  x=>x.file.modality='audio',x=>x.file.meta.source='other',x=>x.file.meta.storageVerifiedSha256='b'.repeat(64),
  x=>x.file.createdBy='other',x=>x.events.shift(),x=>x.events[0].meta.studyId='other',x=>x.events[0].target='another',
  x=>x.metadata['aisci-sha256']='b'.repeat(64),x=>x.metadata['aisci-media-id']='wrong',
  x=>x.metadata['aisci-account-id']='wrong',x=>x.metadata['aisci-session-id']='wrong'
 ]){
  const h=fixture();corrupt(h);assert.equal((await h.check()).capabilities.canComplete,false,corrupt.toString());
  await assert.rejects(h.check(true),{code:'VISIT_ORIGINAL_REQUIRED'});
 }
});
test('paired acquisition requires unambiguous, measured, single-collector origins across visits',async()=>{
 for(const [change,state] of [
  [x=>x.file.meta.hubTechnicalQuality.sourceSha256='b'.repeat(64),'quality'],
  [x=>x.events.pop(),'quality'],[x=>x.file.meta.hubTechnicalQuality.values.samples=22,'quality'],
  [x=>x.files.push({...x.file,id:'file2'}),'multiple'],
  [x=>x.others.push({createdBy:'another'}),'collector']
 ]){
  const x=fixture();change(x);assert.equal((await x.check()).originals.original,state);
  await assert.rejects(x.check(true),{code:'VISIT_ORIGINAL_REQUIRED'});
 }
 const x=fixture();x.events.pop();
 const ordinary={...visit,visitPlan:{...visit.visitPlan,requirements:[{...rawRequirement('tongue'),id:'original'}]}};
 assert.equal((await x.check(false,ordinary)).originals.original,'verified');
});
