import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {createVisitFileUploadService} from './file-upload.mjs';

function setup(change,{pending=false,saved=true}={}){
 const user={tenantId:'tenant',accountId:'actor',authVersion:1};
 const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
 const counters={transactions:0,authorizations:0,reads:0,updates:0,audits:0,ingests:0};
 const digest=createHash('sha256').update('synthetic').digest('hex');
 const value={studyId:'study',visitId:'visit',fileId:'file',taskId:'task',sourceSha256:digest,receipt:{requestKey:'original-key',action:'file.preprocessed',targetId:'visit',studyId:'study'}};
 const tx={
  subjectVisit:{findFirst:async({select})=>({scheduleState:select.scheduleState&&pending?'pending_anchor':'scheduled',id:'visit',subjectId:'subject',enrollmentId:'enrollment',protocolVersionId:'protocol',subject:{subjectId:'SYNTHETIC'}})},
  studyEnrollment:{findFirst:async()=>({id:'enrollment',subjectId:'subject',protocolVersionId:'protocol',status:'enrolled'})},
  processingTask:{findFirst:async()=>({id:'task'})},
  modalityFile:{findFirst:async()=>change==='source'&&counters.transactions===2?null:{id:'file',storageKey:'synthetic',meta:{sha256:digest}},update:async()=>{counters.updates++;}},
  auditLog:{create:async()=>{counters.audits++;}},
  $queryRaw:async(strings,...values)=>{
   if(strings.join('').includes('SELECT action,target_id,result')){
    assert.deepEqual(values,['tenant','actor','original-key']);
    const request_hash=createHash('sha256').update(JSON.stringify({parserVersion:'parseFormalFeatureFile-v1',studyId:'study',visitId:'visit',subjectId:'subject',modality:'eeg',filename:'original.csv',digest})).digest('hex');
    return saved?[{action:'file.preprocessed',target_id:'visit',request_hash,result:value}]:[];
   }
   return [];
  },
 };
 const studies={withResearchStudyTransaction:async(_user,_study,operation,callback)=>{
  assert.equal(operation,'read');counters.transactions++;
  return callback(tx,{...scope,executionProjectId:'project'});
 }};
 const core={readVisit:async()=>{},authorizeUpload:async()=>{
  counters.authorizations++;
  if(change==='authority'&&counters.transactions===2)throw Object.assign(Error('current upload revoked'),{status:403});
 },lockBinding:async(_tx,_scope,binding)=>assert.equal(binding.requireCurrentConsent,true),ingest:async()=>{counters.ingests++;throw Error('must not re-ingest');}};
 const storage={getStream:async()=>{counters.reads++;return Readable.from(['synthetic']);}};
 return {user,counters,api:createVisitFileUploadService({studies,core,storage})};
}

test('reverify rechecks upload authority between receipt resolution and storage verification before object I/O or writes',async()=>{
 const {user,counters,api}=setup('authority');
 await assert.rejects(api.reverify(user,'study','visit','original-key'),error=>error.status===403);
 assert.deepEqual(counters,{transactions:2,authorizations:2,reads:0,updates:0,audits:0,ingests:0});
});

test('reverify refuses a source that changes after receipt lookup before object I/O or writes',async()=>{
 const {user,counters,api}=setup('source');
 await assert.rejects(api.reverify(user,'study','visit','original-key'),error=>error.code==='FILE_SOURCE_CHANGED');
 assert.deepEqual(counters,{transactions:2,authorizations:2,reads:0,updates:0,audits:0,ingests:0});
});

const input={requestKey:'original-key',filename:'original.csv',modality:'eeg',contentBase64:Buffer.from('synthetic').toString('base64')};
test('P10: locked pending-anchor visit rejects a new file before ingest or storage, even with upload permission',async()=>{
 const {user,counters,api}=setup(null,{pending:true,saved:false});
 await assert.rejects(api.upload(user,'study','visit',input),e=>e.code==='VISIT_ANCHOR_UNRESOLVED'&&e.status===409);
 assert.deepEqual(counters,{transactions:1,authorizations:1,reads:0,updates:0,audits:0,ingests:0});
});
test('P10: pending anchor still allows the original successful receipt and exact replay but no substituted content',async()=>{
 const {user,counters,api}=setup(null,{pending:true});
 const receipt=await api.receipt(user,'study','visit',input.requestKey);
 assert.equal(receipt.fileId,'file');assert.equal(receipt.storageIntegrity.status,'verified');
 assert.deepEqual(await api.upload(user,'study','visit',input),receipt);
 for(const patch of [{filename:'other.csv'},{modality:'audio'},{contentBase64:Buffer.from('other').toString('base64')}]){
  await assert.rejects(api.upload(user,'study','visit',{...input,...patch}),e=>e.code==='RESEARCH_REQUEST_KEY_CONFLICT'&&e.status===409);
 }
 assert.equal(counters.ingests,0);assert.equal(counters.updates,0);assert.equal(counters.audits,0);assert.equal(counters.reads,2);
});
