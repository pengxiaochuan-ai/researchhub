import assert from 'node:assert/strict';
import test from 'node:test';
import {createFeatureSourceService,assertFeatureInventory} from './feature-source-service.mjs';
import {randomUUID} from 'node:crypto';
import {approveNewAnalysisFixtureAccount} from './analysis-admission-fixture.mjs';
import {createT15AnalysisCore} from './t15-analysis-core.mjs';
import {createT15AnalysisService} from './t15-analysis-service.mjs';
import {createT15AnalysisFixture} from './t15-analysis-fixture.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {validAnalysisPreview,validAnalysisSnapshot} from '../../src/formal-analysis-session.js';
import {rawMetrics,rawVersions} from '../../src/raw-technical-analysis.js';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createMaterialAccess} from '../ai-agent/session-materials-controller.mjs';
import {createSessionMediaIngests} from '../ai-agent/session-media-ingests.mjs';
import {createMediaIngestNative} from '../../scripts/ai-session-media-ingest-native.mjs';
import {createSessionMedia} from '../ai-agent/session-media.mjs';
import {createMediaInspection} from '../../scripts/ai-session-media-inspection.mjs';
import {identifyMediaFile} from '../../src/media-content-identity.js';

const root=process.env.RH_TEST_WORKSPACE_ROOT||fileURLToPath(new URL('../../../',import.meta.url));
const {loadFixtureInput}=await import(resolve(root,'app/server/scripts/wp01/local-config.mjs'));
const {assertFixtureTarget,validateFixtureConfig,withFixtureTransaction}=await import(resolve(root,'app/server/scripts/wp01/fixture-guard.mjs'));
const {env}=loadFixtureInput(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
const {load}=runtimeDependencies();
const assign=load('study-operations/formal-response-assignment','assignVisitFormInTransaction');
const write=load('study-operations/formal-response-commands','writeAnswersInTransaction');
const review=load('study-operations/formal-response-review','reviewFormalResponseInTransaction');
const StudyOperations=load('study-operations/study-operations.service','StudyOperationsService');

// Independent PCM reference for the known mono 24-bit synthetic recording.
// Do not infer general WAV support from this fixture-specific reader.
function referenceRms(bytes) {
  assert.equal(bytes.indexOf('fmt '),12);
  assert.equal(bytes.readUInt16LE(20),65534);
  assert.equal(bytes.readUInt16LE(22),1);
  assert.equal(bytes.readUInt32LE(24),44100);
  assert.equal(bytes.readUInt16LE(34),24);
  assert.equal(bytes.readUInt16LE(44),1);
  const offset=bytes.indexOf('data')+8;
  const count=bytes.readUInt32LE(offset-4)/3;
  assert.equal(count,88200);
  assert.equal(offset+count*3,bytes.length);
  let power=0;
  for(let i=offset;i<bytes.length;i+=3)power+=(bytes.readIntLE(i,3)/8388608)**2;
  return Math.sqrt(power/count);
}

test('06.4 and 07.2: ingest WAV, approve technical basis only, revalidate and revoke',async()=>{
  assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
  const prefix=validateFixtureConfig(env).runId+'__raw_'+randomUUID().slice(0,8);
  const directory=await mkdtemp(join(tmpdir(),'rh-feature25-'));
  let tenant;
  try{
    await assert.rejects(withFixtureTransaction(env,'direct',async tx=>{
      const f=await createT15AnalysisFixture(tx,prefix,1),{scope,user,id,studyId}=f;
      await approveNewAnalysisFixtureAccount(tx,f);
      const prisma={withTenantTransaction:async(_t,_g,_p,fn)=>fn(tx),forTenant:()=>tx};
      const studies=createResearchStudiesService({prisma,scope:{product:'researchhub',allowedTenantIds:[id.tenant]},
        lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),
        createResearchProject:()=>{throw Error('unused creation');}});
      tenant=id.tenant;

      const agent={tenantId:id.tenant,agentId:id.tenant+'-kb-research'};
      await tx.agent.create({data:{tenantId:id.tenant,id:agent.agentId,key:'synthetic-source',type:'research',name:'合成上传',opencodeRoot:'test-only'}});
      await tx.agentConfig.create({data:{...agent,identity:'synthetic only',model:{},tools:['file.read'],env:{},skillsEnabled:[]}});
      await tx.agentAccess.create({data:{...agent,scopeKey:user.accountId,accountId:user.accountId}});
      const actor={...user,...scope};
      const {id:sid}=await tx.session.create({data:{...scope,...agent,accountId:user.accountId,channel:'knowledge',contextKey:'hub:lingshu-xinyu:conversation:'+randomUUID()}});
      const sourceAccess=createMaterialAccess({ids:{tenant:id.tenant},load,transaction:(_u,fn)=>fn(tx)});

      const Chunk=load('sessions/chat-chunk-upload','ChatChunkUploadStore');
      const chunks=new Chunk({rootDirectory:directory,allowedExtensions:new Set(['.wav'])});
      const store=new Map(),storage={
        async statObject(key){const x=store.get(key);if(!x)throw {code:'NoSuchKey'};return {size:x.bytes.length,metaData:x.meta};},
        async putFile(key,path,_type,meta){store.set(key,{bytes:await readFile(path),meta});},
        async getStream(key){return Readable.from([store.get(key).bytes]);},
        downloadToFile:(key,path)=>writeFile(path,store.get(key).bytes)
      };
      const media=createSessionMedia({
        access:sourceAccess,chunks,storage,
        inspectSignature:input=>load('sessions/chat-upload-inspector','inspectChatUploadFile')(input),
        inspectMedia:createMediaInspection({parse:load('ingest/media-inspection','parseFfprobeOutput'),classify:load('ingest/media-inspection','classifyFfprobeFailure')}),
        parseRange:load('sessions/sessions.service','parseAttachmentByteRange')
      });

      const scopeKey='hub-study-uploads-v1';
      const ingests=createSessionMediaIngests({studies,sourceAccess,storage,scopeKey,allowedStudyIds:[studyId],
        sourceScope:scope,parseRange:load('sessions/sessions.service','parseAttachmentByteRange'),
        native:createMediaIngestNative({load,scopeKey,allowNativeTargets:true})});
      const {readTechnicalSource}=ingests;
      const core=createT15AnalysisCore({load,requireApprovedSyntheticScope:true,readTechnicalSource});
      const api=createT15AnalysisService({studies,core}),ops=new StudyOperations(prisma);

      const definition={schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',
        purposeKey:'synthetic-research-only',method:'descriptive',statisticalUnit:'subject',
        protocolVersionId:id.protocol,visitCode:'BASELINE',sourceKind:'raw_technical',
        subjectIds:[f.subjects[0].subjectId],variables:[rawMetrics[0].variable],...rawVersions,reason:'Synthetic raw technical verification'};
      await setContext(tx,user,id.group,id.project);await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
      await assert.rejects(()=>api.submitPlan(user,studyId,{requestKey:prefix+'-early',definition}),e=>e.code==='ANALYSIS_RAW_SOURCE_UNAVAILABLE');

      let assignment,locked,ref,rms;
      {
        const key=prefix+'-one',visit=f.subjects[0].visitId;
        await ops.updateVisitInTransaction(tx,user,visit,{status:'in_progress',expectedVersion:0},id.group,id.project);
        const filename='test.wav',mimeType='audio/wav';
        const bytes=await readFile(resolve(root,'researchhub/.tmp/audio-ingestion-2026-11-19/synthetic-voice.wav'));
        const identity=await identifyMediaFile(new File([bytes],filename,{type:mimeType}));
        const start=await media.initialize(actor,sid,{requestKey:'upload-'+randomUUID(),filename,mimeType,size:bytes.length,fileIdentity:identity.fileIdentity});
        await media.chunk(actor,sid,start.uploadId,0,Readable.from([bytes]),bytes.length);
        const uploaded=await media.complete(actor,sid,start.uploadId);
        const prepare=()=>ingests.prepare(actor,sid,uploaded.id,{studyId,subjectId:f.subjects[0].subjectId,subjectVisitId:visit,collectedAt:null,requestKey:'register-'+randomUUID()});
        assert.equal(uploaded.inspectionState,'complete');
        const planned=await prepare();
        const result=await ingests.confirm(actor,sid,uploaded.id,planned.id,{expectedVersion:planned.version,confirmationHash:planned.confirmationHash});
        assert.equal(result.quality.state,'measured');
        rms=referenceRms(bytes);
        assert.equal(result.quality.values.samples,88200);
        assert.ok(rms>0&&Math.abs(result.quality.values.rms-rms)<1e-12);
        assert.equal(result.visit.id,visit);
        const a=await assign(tx,user,scope,visit,id.form);
        const answers={value:3,completed:true};
        const saved=await write(tx,user,scope,a.id,{requestKey:key+'-submit',expectedVersion:0,kind:'submit',answers});
        const checked=await review(tx,user,scope,a.id,{requestKey:key+'-review',expectedVersion:saved.version,expectedRef:saved.ref,kind:'review_approved'});
        assignment=a.id;ref=saved.ref;
        locked=await review(tx,user,scope,a.id,{requestKey:key+'-lock',expectedVersion:checked.version,expectedRef:saved.ref,kind:'lock'});
        await ops.completeVisitInTransaction(tx,user,visit,{expectedVersion:1},id.group,id.project);
      }

      const {planId}=await api.submitPlan(user,studyId,{requestKey:prefix+'-plan',definition});
      await assert.rejects(()=>api.preview(user,studyId,planId),e=>e.code==='ANALYSIS_PLAN_NOT_APPROVED');
      await api.reviewPlan(user,studyId,planId,{requestKey:prefix+'-approve',expectedSequence:0,decision:'approved',reason:'Reviewed technical scope'});
      const plan=await api.readPlan(user,studyId,planId),preview=await api.preview(user,studyId,planId);
      assert(validAnalysisPreview(preview,plan));
      const {snapshotId}=await api.release(user,studyId,planId,{requestKey:prefix+'-release',previewHash:preview.manifestHash,reason:'Approved technical data'});
      const snapshot=await api.readSnapshot(user,studyId,snapshotId,'dispatch');
      assert(validAnalysisSnapshot(snapshot,plan,snapshotId));

      const source=createFeatureSourceService({studies,core,analysis:api});
      const query={snapshotId,expectedHash:snapshot.basis.manifestHash};
      const inspect=phase=>source.inspect(user,studyId,query,phase);
      assert.deepEqual(await inspect('dispatch'),{state:'technical_only',featureReady:false,snapshotId,manifestHash:query.expectedHash,modality:'audio',subjects:1});
      await assert.rejects(()=>source.inspect(user,studyId,{snapshotId,expectedHash:'c'.repeat(64)}),{code:'FEATURE_SOURCE_CHANGED'});
      await assert.rejects(()=>source.project(user,studyId,{planId,releaseId:snapshotId}),{code:'FEATURE_RELEASE_REQUIRED'});
      await assert.rejects(()=>source.inspect({...user,authVersion:user.authVersion+1},studyId,query),e=>(e.code??e.getResponse?.()?.code)==='AUTH_SESSION_EXPIRED');

      const row=snapshot.manifest.rows[0],sourceRef=row.cells[0].source;
      assert.ok(Math.abs(row.cells[0].value-rms)<1e-12);
      await inspect('snapshot');
      const inventory=refs=>assertFeatureInventory(tx,user,scope,studyId,id.protocol,[{
        subjectId:row.subjectId,enrollmentId:row.enrollmentId,visits:[{id:row.visitId,sources:refs}],
      }],scopeKey);
      const active={...sourceRef,modality:'audio'};
      await inventory([active]);
      await assert.rejects(()=>inventory([]),{code:'FEATURE_SOURCE_CHANGED'});
      await assert.rejects(()=>inventory([{...active,auditId:'obsolete'}]),{code:'FEATURE_SOURCE_CHANGED'});
      await assert.rejects(()=>source.recompute(user,studyId,{...query,selectionId:'no-approval',registrationId:active.registrationId}),{code:'FEATURE_RELEASE_REQUIRED'});
      await assert.rejects(()=>source.recompute(user,studyId,{...query,selectionId:'fake',registrationId:active.registrationId,approvalStatus:'approved'}),{code:'RESEARCH_INPUT_INVALID'});
      console.log('Active registration, empty inventory and obsolete audit checked. Forged release and unreviewed selection rejected.');
      console.log('WAV mono 44100 Hz 24 bit, 88200 samples. Technical RMS matches independent PCM reference. No scientific release.');

      const held=new Map(store);
      store.clear();
      await assert.rejects(()=>inspect('publish'),{code:'ANALYSIS_RAW_SOURCE_UNAVAILABLE'});
      for(const [key,data] of held)store.set(key,data);
      await inspect('export');

      const unlocked=await review(tx,user,scope,assignment,{requestKey:prefix+'-unlock',kind:'unlock',
        expectedVersion:locked.version,expectedRef:ref,reason:'Synthetic observation correction'});
      const corrected=await write(tx,user,scope,assignment,{requestKey:prefix+'-correct',kind:'correct',
        expectedVersion:unlocked.version,expectedRef:ref,answers:{value:2,completed:true},
        reason:'Synthetic observation correction 3 to 2'});
      const reviewed=await review(tx,user,scope,assignment,{requestKey:prefix+'-check',kind:'review_approved',expectedVersion:corrected.version,expectedRef:corrected.ref});
      await review(tx,user,scope,assignment,{requestKey:prefix+'-relock',kind:'lock',expectedVersion:reviewed.version,expectedRef:corrected.ref});
      const current=await load('study-operations/formal-response-visits','readFormalVisitInTransaction')(tx,user,scope,f.subjects[0].visitId);
      assert.equal(current.completionIntegrity,'requires_review');
      await assert.rejects(()=>inspect('dispatch'),{code:'ANALYSIS_RAW_SOURCE_UNAVAILABLE'});
      const rechecked=await load('study-operations/formal-visit-evidence','reverifyCompletedVisitInTransaction')(tx,user,scope,current.id,{
        expectedVersion:current.version,reason:'Reviewed corrected baseline'});
      assert.equal(rechecked.completionIntegrity,'current');
      await assert.rejects(()=>inspect('export'),{code:'ANALYSIS_RAW_SOURCE_UNAVAILABLE'});
      await api.reviewPlan(user,studyId,planId,{requestKey:prefix+'-revoke',expectedSequence:1,decision:'revoked',reason:'Synthetic revocation'});
      await assert.rejects(()=>inspect('publish'),e=>e.code==='ANALYSIS_PLAN_NOT_APPROVED');
      console.log('Stale auth, missing bytes, correction, re-verification and revoked review rejected.');
      throw Error('FEATURE_SOURCE_ROLLBACK');
    }),/FEATURE_SOURCE_ROLLBACK/);
    await withFixtureTransaction(env,'direct',async tx=>assert.equal(await tx.tenant.count({where:{id:tenant}}),0),{readOnly:true});
    console.log('Rollback confirmed by separate read.');
  }finally{await rm(directory,{recursive:true,force:true});}
});
