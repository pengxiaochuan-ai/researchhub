import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {Readable} from 'node:stream';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalMaterialAccess} from '../../scripts/local-session-materials.mjs';
import {createLocalSessionMediaIngests} from '../../scripts/local-session-media-ingests.mjs';
import {createSessionMedia} from './session-media.mjs';
import {createMediaInspection} from '../../scripts/ai-session-media-inspection.mjs';
import {createEeglabInspection,inspectEeglabSignature} from '../../scripts/ai-session-eeglab-inspection.mjs';
import {assertEeglabSchemaReady} from '../../scripts/ai-session-eeglab-schema.mjs';
import {inspectEeglabEnvelope} from '../eeglab/envelope.mjs';
import {identifyMediaFile} from '../../src/media-content-identity.js';

test('P1 06.3 one synthetic visit: tongue, WAV, missing FDT rejected then matching pair, read and rollback',async()=>{
 const root=process.env.RH_TEST_WORKSPACE_ROOT||new URL('../../../',import.meta.url).pathname;
 const {loadFixtureInput}=await import(join(root,'app/server/scripts/wp01/local-config.mjs'));
 const {assertFixtureTarget,withFixtureTransaction}=await import(join(root,'app/server/scripts/wp01/fixture-guard.mjs'));
 const {env}=loadFixtureInput(join(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const require=createRequire(join(root,'app/server/package.json'));
 require('ts-node').register({project:join(root,'app/server/tsconfig.json'),transpileOnly:true});
 const load=(path,name)=>require('./src/'+path+'.ts')[name];
 const json=file=>JSON.parse(readFileSync(join(root,file)));
 const {ids}=json('.tmp/researchhub-knowledge-local/runtime.json');
 const target=json('researchhub/docs/testing/evidence/study-data-linkage-2026-11-19/before/target.json');
 const {cases}=json('researchhub/.tmp/eeglab-ui-fixtures-2026-11-19/manifest.json');
 const pair=cases.find(c=>c.id==='external-pair'),missing=cases.find(c=>c.id==='missing-fdt');
 const incomplete=await inspectEeglabEnvelope(missing.archive),complete=await inspectEeglabEnvelope(pair.archive);
 assert.equal(incomplete.members.length,1);assert.equal(complete.members.length,2);
 assert.deepEqual(incomplete.members[0],complete.members[0]);
 const wav=await readFile(join(root,'researchhub/.tmp/audio-ingestion-2026-11-19/synthetic-voice.wav'));
 const png=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=640x480','-frames:v','1','-f','image2pipe','-vcodec','png','-'],{timeout:10000});
 const sid='rh-visit25-'+randomUUID(),rollback=Symbol('rollback'),files=[];
 const directory=await mkdtemp(join(tmpdir(),'rh-visit25-'));
 try{
  await assert.rejects(withFixtureTransaction(env,'direct',async tx=>{
   await assertEeglabSchemaReady(tx);
   const account=await tx.account.findUnique({where:{id:ids.admin}});
   const owner={tenantId:ids.tenant,accountId:ids.admin,studyGroupId:ids.group,researchProjectId:ids.project};
   const user={...owner,authVersion:account.authVersion,role:account.role,isTenantAdmin:account.isTenantAdmin};
   const context=()=>tx.$queryRawUnsafe("SELECT set_config('app.tenant_id',$1,true),set_config('app.study_group_id',$2,true),set_config('app.research_project_id',$3,true),set_config('app.account_id',$4,true)",ids.tenant,ids.group,ids.project,ids.admin);
   await context();
   await tx.session.create({data:{...owner,id:sid,agentId:ids.tenant+'-kb-research',title:'合成三模态访视回滚',channel:'knowledge',contextKey:'hub:lingshu-xinyu:conversation:'+randomUUID()}});
   await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
   const Chunk=load('sessions/chat-chunk-upload','ChatChunkUploadStore');
   const chunks=new Chunk({rootDirectory:directory,allowedExtensions:new Set(['.wav','.png','.eeglab'])});
   const store=new Map(),storage={
    async statObject(key){const x=store.get(key);if(!x)throw {code:'NoSuchKey'};return {size:x.bytes.length,metaData:x.meta};},
    async putFile(key,path,_type,meta){store.set(key,{bytes:await readFile(path),meta});},
    async getStream(key){return Readable.from([store.get(key).bytes]);},
    downloadToFile:(key,path)=>writeFile(path,store.get(key).bytes)
   };
   const media=createSessionMedia({
    access:createLocalMaterialAccess({env,ids,load,transaction:(_u,fn)=>fn(tx)}),chunks,storage,
    inspectSignature:input=>/\.eeglab$/.test(input.filename)?inspectEeglabSignature(input):load('sessions/chat-upload-inspector','inspectChatUploadFile')(input),
    inspectMedia:createMediaInspection({parse:load('ingest/media-inspection','parseFfprobeOutput'),classify:load('ingest/media-inspection','classifyFfprobeFailure'),inspectEeglab:createEeglabInspection({python:process.env.RH_EEGLAB_PYTHON})}),
    parseRange:load('sessions/sessions.service','parseAttachmentByteRange')
   });
   const ingests=(await createLocalSessionMediaIngests({env,ids,load,require,storage,transaction:fn=>fn(tx)})).service;
   const list=async()=>ingests.subjectList(user,target.studyId,target.subjectId,{visitId:target.visitId});
   const visit={studyId:target.studyId,subjectId:target.subjectId,subjectVisitId:target.visitId,collectedAt:null};
   const upload=async(filename,mimeType,bytes,modality)=>{
    await context();
    const identity=await identifyMediaFile(new File([bytes],filename,{type:mimeType}));
    const start=await media.initialize(user,sid,{requestKey:'upload-'+randomUUID(),filename,mimeType,size:bytes.length,fileIdentity:identity.fileIdentity});
    await media.chunk(user,sid,start.uploadId,0,Readable.from([bytes]),bytes.length);
    const saved=await media.complete(user,sid,start.uploadId);
    const prepare=()=>ingests.prepare(user,sid,saved.id,{...visit,requestKey:'register-'+randomUUID()});
    if(!modality){
     assert.equal(saved.inspectionState,'unavailable');assert.equal(saved.inspection.failureCode,'missing_fdt');
     await assert.rejects(prepare,e=>e.code==='MEDIA_INGEST_SOURCE_UNAVAILABLE');
     console.log('missing_fdt prevented registration');
     return;
    }
    assert.equal(saved.inspectionState,'complete');assert.equal(saved.modality,modality);
    if(modality==='audio'){
     assert.equal(saved.inspection.sampleRateHz,44100);
     assert.equal(saved.inspection.bitDepth,24);
    }
    const planned=await prepare();
    const confirm=()=>ingests.confirm(user,sid,saved.id,planned.id,{expectedVersion:planned.version,confirmationHash:planned.confirmationHash});
    const result=await confirm();
    assert.equal(result.state,'committed');assert.equal(result.visit.id,target.visitId);
    assert.equal(result.quality.state,'measured');
    assert.deepEqual((await confirm()).receipt,result.receipt);
    if(modality==='eeg')assert.deepEqual(result.source.inspection.members,pair.inspection.members);
    const file=await tx.modalityFile.findUnique({where:{id:result.receipt.modalityFileId}});
    assert.equal(file.status,'needs_review');assert.equal(file.meta.hubMediaIngest.featuresGenerated,false);
    assert.equal(file.kind,'raw');assert.equal(file.modality,modality);assert.equal(file.subjectVisitId,target.visitId);
    assert.equal(file.meta.sha256,createHash('sha256').update(bytes).digest('hex'));
    files.push({id:file.id,ingestId:result.id,bytes,modality});
    console.log(modality,result.state,result.quality?.state,file.status);
   };
   await upload('synthetic.png','image/png',png,'tongue');
   await upload('synthetic.wav','audio/x-wav',wav,'audio');
   const previous=(await list()).items.map(x=>x.id);
   await upload('eeglab-originals.eeglab','application/zip',await readFile(missing.archive));
   assert.deepEqual((await list()).items.map(x=>x.id),previous);
   await upload('eeglab-originals.eeglab','application/zip',await readFile(pair.archive),'eeg');
   assert.equal(new Set(files.map(f=>f.id)).size,3);
   const after=await list();
   for(const file of files){
    const matches=after.items.filter(x=>x.receipt.modalityFileId===file.id);
    assert.equal(matches.length,1);assert.equal(matches[0].id,file.ingestId);
    await assert.rejects(ingests.content({...user,authVersion:user.authVersion+1},target.studyId,target.subjectId,file.ingestId),e=>[401,403,404].includes(e.status??e.getStatus?.()));
    const result=await ingests.content(user,target.studyId,target.subjectId,file.ingestId),parts=[];
    for await(const part of result.stream)parts.push(part);
    assert.deepEqual(Buffer.concat(parts),file.bytes);
   }
   console.log('One visit and one session, three distinct records and originals read back byte-for-byte.');
   throw rollback;
  }),e=>{if(e!==rollback)throw e;return true;});
  await withFixtureTransaction(env,'direct',async tx=>{
   assert.equal(await tx.session.count({where:{id:sid}}),0);
   assert.equal(await tx.modalityFile.count({where:{id:{in:files.map(f=>f.id)}}}),0);
  },{readOnly:true});
 }finally{await rm(directory,{recursive:true,force:true});}
});
