import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {measureRaw,qualityValues} from './session-raw-quality.mjs';
import {createEeglabEnvelope} from '../../src/eeglab-envelope.js';

const digest=b=>createHash('sha256').update(b).digest('hex');
function ff(input){
 const b=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i',...input,'pipe:1']);
 if(input.at(-1)==='wav'){
  // The stdout muxer cannot seek to finalize RIFF chunk sizes.
  const data=b.indexOf('data');
  b.writeUInt32LE(b.length-8,4);b.writeUInt32LE(b.length-data-8,data+4);
 }
 return b;
}
const measure=(kind,bytes,extension,inspection,source_sha256=digest(bytes))=>measureRaw(
 {getStream:async()=>Readable.from([bytes])},{byte_size:bytes.length,source_sha256,inspection,extension},kind);

test('PNG decodes RGB values and reports a uniform frame, independent of the header',async()=>{
 const bytes=ff(['color=c=black:s=32x16:d=1','-frames:v','1','-pix_fmt','rgb24','-c:v','png','-f','image2pipe']);
 const out=await measure('tongue',bytes,'png',{width:32,height:16});
 assert.deepEqual(out,{samples:512,red:0,green:0,blue:0,uniform:true});
 await assert.rejects(measure('tongue',bytes,'png',{width:32,height:15}),{code:'MEDIA_QUALITY_UNAVAILABLE'});
});
test('WAV decodes exact sample values, including silence and maximum negative amplitude',async()=>{
 const bytes=ff(['aevalsrc=0.5:s=8000:d=1','-c:a','pcm_s16le','-f','wav']);
 assert.deepEqual(await measure('audio',bytes,'wav',{channels:1}),{samples:8000,rms:0.5,peak:0.5,fullScale:0});
 const silence=ff(['aevalsrc=0:s=8000:d=1','-c:a','pcm_s24le','-f','wav']);
 assert.deepEqual(await measure('audio',silence,'wav',{channels:1}),{samples:8000,rms:0,peak:0,fullScale:0});
 const full=ff(['aevalsrc=-1:s=8000:d=31','-c:a','pcm_s16le','-f','wav']);
 assert.deepEqual(await measure('audio',full,'wav',{channels:1}),{samples:240000,rms:1,peak:1,fullScale:240000});
});
test('MP4 limits the measured range to the first 32 decoded frames',async()=>{
 const bytes=ff(['color=c=black:s=160x90:r=25:d=2','-c:v','mpeg4','-movflags','frag_keyframe+empty_moov','-f','mp4']);
 const out=await measure('video',bytes,'mp4',{});
 assert.equal(out.samples,32);assert.equal(out.duplicates,31);assert.equal(out.gray,0);
});
test('invalid source bytes never generate measurements',async()=>{
 await assert.rejects(measure('audio',Buffer.from('bad-data'),'wav',{channels:1},'a'.repeat(64)),{code:'MEDIA_INGEST_SOURCE_CHANGED'});
 await assert.rejects(measure('audio',Buffer.from('bad-data'),'wav',{channels:1}),{code:'MEDIA_QUALITY_UNAVAILABLE'});
 assert.equal(qualityValues('eeg',{samples:1,nonFinite:0,constantChannels:1,rms:Infinity},{channels:1,samplesPerEpoch:1,epochCount:1}),null);
});
for(const layout of ['embedded','paired','nonfinite'])test('EEGLAB '+layout+' signal data', {skip:!process.env.RH_EEGLAB_PYTHON},async()=>{
 const bytes=execFileSync(process.env.RH_EEGLAB_PYTHON,['-I','-c',`
import sys,io
import scipy.io as sio
import numpy as np
b=io.BytesIO()
sio.savemat(b, {'nbchan':2,'srate':256,'pnts':3,'trials':1,'data':${layout==='embedded'?'np.array([[1.,1.,1.],[0.,-2.,2.]])':"'signal.fdt'"}})
sys.stdout.buffer.write(b.getvalue())`]);
 const parts=[new File([bytes],'signal.set')];
 if(layout!=='embedded')parts.push(new File([Float32Array.from([1,0,1,-2,1,layout==='paired'?2:NaN])],'signal.fdt'));
 const raw=Buffer.from(await (await createEeglabEnvelope(parts)).arrayBuffer());
 const result=await measure('eeg',raw,'eeglab',{channels:2,samplesPerEpoch:3,epochCount:1});
 assert.deepEqual(result,layout==='nonfinite'?{samples:6,nonFinite:1,rms:null,constantChannels:null}:{samples:6,nonFinite:0,rms:Math.sqrt(11/6),constantChannels:1});
});

import {createSessionMediaIngests} from './session-media-ingests.mjs';
import {mediaIngestSnapshot} from './session-media-ingest-contract.mjs';

function session(){
 const bytes=ff(['color=c=black:s=16x16:d=1','-frames:v','1','-pix_fmt','rgb24','-c:v','png','-f','image2pipe']);
 const actor={tenantId:'t',accountId:'a',authVersion:1,studyGroupId:'g',researchProjectId:'p'};
 const source={studyGroupId:'g',researchProjectId:'p',sessionId:'sid'};
 const target={studyName:'study',subject:{id:'subject',subjectId:'test'},enrollment:{id:'enrollment'},protocol:{id:'protocol'},visit:{id:'visit',name:'test1'}};
 const permissionRef={kind:'native',id:'a',version:1};
 const media={id:'mid',version:1,inspection_attempt_id:'attempt',account_id:'a',session_id:'sid',study_group_id:'g',research_project_id:'p',
  archive_state:'archived',inspection_state:'complete',inspection_classification:'valid',source_sha256:digest(bytes),storage_key:'key',extension:'png',byte_size:bytes.length,
  inspection:{hasImage:true,hasVideo:false,hasAudio:false,width:16,height:16}};
 const snapshot=mediaIngestSnapshot(media,target,permissionRef);
 const plan={id:'plan',state:'planned',version:1,source_version:1,source_sha256:media.source_sha256,media_id:'mid',subject_id:'subject',session_id:'sid',
  study_id:'study',study_group_id:'g',research_project_id:'p',source_study_group_id:'g',source_research_project_id:'p',visit_id:'visit',
  enrollment_id:'enrollment',protocol_id:'protocol',confirmation_hash:snapshot.hash,snapshot,permission_ref:permissionRef};
 let file,reads=0,writes=0;
 const audit=[],statuses=[],control={permitted:true,afterRead:()=>{}};
 const tx={processingStatus:{create:async({data})=>statuses.push(data)},$executeRawUnsafe:async sql=>assert.match(sql,/pg_advisory_xact_lock/),auditLog:{create:async({data})=>{audit.push(data.action);if(data.action==='hub_media_ingest_quality_failed')control.failure=data.meta;return {id:'audit'};}},
  modalityFile:{create:async({data})=>file={id:'file',createdAt:new Date(),...data},findFirst:async()=>file,update:async({data})=>{file={...file,...data};writes++;}},
  $queryRawUnsafe:async(sql,...args)=>{
   if(sql.includes('session_media_uploads'))return [media];
   if(sql.includes('JOIN public.modality_file')){
    assert.match(sql,/FOR SHARE OF i,f/);
    assert.deepEqual(args,['t','a','study','g','p','subject','visit','s','tongue']);
    const saved=file.meta.hubTechnicalQuality;
    return Array.from({length:control.matches??1},()=>({...plan,audit_id:plan.receipt.auditId,
     quality_audit_id:saved?.auditId,quality_state:saved?.state,file_status:file.status}));
   }
   if(sql.startsWith('UPDATE rh_ai.session_media_ingests')){Object.assign(plan,{version:2,state:'committed',modality_file_id:'file',receipt:JSON.parse(args[1])});return [plan];}
   if(sql.startsWith('SELECT * FROM rh_ai.session_media_ingests'))return [plan];
   if(sql.includes('set_config')||sql.includes('pg_advisory')||sql.includes('public.modality_file')||sql.startsWith('SELECT id FROM rh_ai.session_media_ingests'))return [];
   throw Error(sql);
  }};
 const context={studyId:'study',studyGroupId:'g',executionProjectId:'p'};
 tx.subjectVisit={findFirst:async({where})=>{
  assert.equal(where.visitPlan.is.code,'BASELINE');
  if(control.repeating&&where.visitPlan.is.allowRepeat===false)return null;
  assert.equal(where.scheduleState,'scheduled');assert.equal(where.status,'completed');
  assert.equal(where.acceptanceFixture,false);
  assert.deepEqual([where.tenantId,where.studyGroupId,where.researchProjectId,where.id,where.subjectId,
   where.protocolVersionId,where.enrollmentId],['t','g','p','visit','subject','protocol','enrollment']);
  return control.completed?{id:'visit'}:null;
 }};
 tx.auditLog.findFirst=async({where,select})=>{
  if(where.action==='hub_media_ingest_quality_failed'){
   assert.deepEqual(select,{meta:true});
   assert.deepEqual(where,{tenantId:'t',studyGroupId:'g',researchProjectId:'p',accountId:'a',
    action:'hub_media_ingest_quality_failed',target:'plan'});
   return control.failure?{meta:control.failure}:null;
  }
  assert.deepEqual(where,{id:'audit',tenantId:'t',studyGroupId:'g',researchProjectId:'p',accountId:'a',
   action:'hub_media_ingest_quality_recorded',target:'plan'});
  return control.auditMissing?null:{meta:{sessionId:'sid',studyId:'study'}};
 };
 const api=createSessionMediaIngests({scopeKey:'s',allowedStudyIds:['study'],native:{
  currentInTx:async()=>({permissionRef}),targetInTx:async()=>target,qualityAllowed:async()=>control.permitted},
  studies:{withResearchStudyTransaction:async(u,study,op,fn)=>fn(tx,{studyId:study,studyGroupId:'g',executionProjectId:'p'})},
  sourceAccess:{transaction:async(_u,sid,fn)=>fn(tx,actor),inTransaction:async(_tx,u,sid,fn)=>fn(tx,actor)},
  storage:{statObject:async()=>({size:control.removed?0:bytes.length,metaData:{'aisci-sha256':digest(bytes),'aisci-media-id':'mid','aisci-account-id':'a','aisci-session-id':'sid'}}),
   getStream:async()=>{reads++;control.afterRead();return Readable.from([control.bad?Buffer.alloc(bytes.length):bytes]);}}});
 const args=[actor,'study','subject','plan'];
 return {actor,control,audit,statuses,
  source:(patch={})=>api.readTechnicalSource(tx,actor,context,{subjectId:'subject',visitId:'visit',
   modality:'tongue',protocolVersionId:'protocol',enrollmentId:'enrollment',...patch}),
  reads:()=>reads,writes:()=>writes,file:()=>file,
  confirm:()=>api.confirm(actor,'sid','mid','plan',{expectedVersion:1,confirmationHash:snapshot.hash}),
  review:()=>api.subjectGet(...args),measure:(sha=digest(bytes))=>api.quality(...args,{sourceSha256:sha})};
}

test('registration measures once, preserves the original receipt and releases only the projected values',async()=>{
 const f=session(),first=await f.confirm();
 assert.equal(first.quality.state,'measured');assert.equal(first.quality.values.samples,256);
 assert.deepEqual(f.statuses.map(x=>[x.status,x.alert]),[['complete',true]]);
 assert.equal(f.file().status,'needs_review');assert.equal(f.file().meta.hubMediaIngest.featuresGenerated,false);
 assert.deepEqual((await f.confirm()).receipt,first.receipt);
 assert.deepEqual((await f.review()).quality,first.quality);assert.deepEqual((await f.measure()).quality,first.quality);
 assert.equal(f.reads(),1);assert.equal(f.writes(),1);
 assert.equal(f.audit.filter(x=>x.endsWith('quality_recorded')).length,1);
 await assert.rejects(f.measure('b'.repeat(64)),{code:'MEDIA_INGEST_SOURCE_CHANGED'});
 f.control.permitted=false;
 assert.equal((await f.review()).quality,undefined);
 await assert.rejects(f.measure(),{code:'MEDIA_INGEST_PERMISSION'});
});

test('withdrawal during processing blocks publication; restored permission can measure the older archive',async()=>{
 const f=session();f.control.afterRead=()=>{f.control.permitted=false;};
 const first=await f.confirm();
 assert.equal(first.state,'committed');assert.equal(first.quality,undefined);assert.equal(f.writes(),0);
 f.control.permitted=true;f.control.afterRead=()=>{};
 assert.equal((await f.review()).quality.state,'pending');
 assert.equal((await f.measure()).quality.state,'measured');assert.equal(f.writes(),1);
 f.file().meta.hubTechnicalQuality.sourceSha256='0'.repeat(64);
 await assert.rejects(f.review(),{code:'MEDIA_INGEST_SOURCE_CHANGED'});
});

test('storage mismatch leaves registration intact and alerts without publishing guessed values',async()=>{
 const f=session();f.control.bad=true;
 const row=await f.confirm();
 assert.equal(row.state,'committed');assert.equal(row.quality.state,'unavailable');
 assert.equal(f.writes(),0);assert.deepEqual(f.statuses.map(x=>[x.status,x.alert]),[['undetermined',true]]);
 assert.equal((await f.review()).quality.state,'unavailable');
 assert.deepEqual((await f.confirm()).receipt,row.receipt);
 assert.equal(f.reads(),1);assert.equal(f.writes(),0);
 f.control.bad=false;
 assert.equal((await f.measure()).quality.state,'measured');
 assert.equal((await f.review()).quality.state,'measured');
 assert.equal(f.statuses.length,2);
 assert.equal(f.reads(),2);assert.equal(f.writes(),1);
});


test('failed quality from another study or session never replaces the current status',async()=>{
 const f=session();f.control.bad=true;
 await f.confirm();
 for(const marker of [{studyId:'other',sessionId:'sid'},{studyId:'study',sessionId:'other'}]){
  f.control.failure=marker;
  assert.equal((await f.review()).quality.state,'pending');
 }
 assert.equal(f.reads(),1);assert.equal(f.writes(),0);
});

test('technical statistics recheck one owned baseline registration without writing or remeasuring',async()=>{
 const f=session();await f.confirm();
 assert.equal((await f.review()).technicalAnalysis,undefined);
 await assert.rejects(f.source(),{code:'MEDIA_INGEST_SOURCE_CHANGED'});
 f.control.completed=true;
 assert.equal((await f.review()).technicalAnalysis,undefined);
 Object.assign(f.actor,{role:'tenant_admin',isTenantAdmin:true});
 assert.deepEqual((await f.review()).technicalAnalysis,{protocolVersionId:'protocol'});
 f.control.repeating=true;
 assert.equal((await f.review()).technicalAnalysis,undefined);
 await f.source(); // Existing technical snapshots retain their original read path.
 f.control.repeating=false;
 const before=[...f.audit];
 const source=await f.source();
 assert.equal(source.auditId,'audit');
 assert.equal(source.item.quality.values.samples,256);
 assert.equal(source.row.modality_file_id,'file');
 assert.equal(source.item.source.sha256,source.media.source_sha256);
 assert.equal(source.item.technicalAnalysis,undefined);
 assert.deepEqual(f.audit,before);
 assert.equal(f.reads(),1);assert.equal(f.writes(),1);
 for(const matches of [0,2]){
  f.control.matches=matches;
  await assert.rejects(f.source(),{code:'MEDIA_INGEST_SOURCE_UNAVAILABLE'});
 }
 f.control.matches=1;
 for(const change of [{protocolVersionId:'new'},{enrollmentId:'new'}])
  await assert.rejects(f.source(change),{code:'MEDIA_INGEST_SOURCE_CHANGED'});
 f.control.auditMissing=true;
 await assert.rejects(f.source(),{code:'MEDIA_INGEST_SOURCE_CHANGED'});
 f.control.auditMissing=false;f.control.removed=true;
 await assert.rejects(f.source(),{code:'MEDIA_INGEST_SOURCE_UNAVAILABLE'});
 f.control.removed=false;f.control.permitted=false;
 await assert.rejects(f.source(),{code:'MEDIA_INGEST_PERMISSION'});
 f.control.permitted=true;
 f.file().meta.hubTechnicalQuality.version='obsolete';
 await assert.rejects(f.source(),{code:'MEDIA_INGEST_SOURCE_CHANGED'});
 assert.deepEqual(f.audit,before);
});
