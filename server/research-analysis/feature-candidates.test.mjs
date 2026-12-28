import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestHash} from '../research-studies/contract.mjs';
import {candidates,measureFeatureCandidate as measure} from './feature-candidates.mjs';
import {projectFeaturePairs} from './feature-pairing.mjs';
import {createFeatureSourceService} from './feature-source-service.mjs';
import {rawMetrics,rawVersions} from '../../src/raw-technical-analysis.js';

const image={protocolId:'color',deviceId:'camera',width:4,height:1,colorSpace:'sRGB',
  calibrationId:'color-patch',regionRule:'selected-patch'};
const signal={protocolId:'samples',deviceId:'recorder',sampleRateHz:256,samples:256,segmentRule:'entire-interval'};
const eeg={...signal,lowHz:8,highHz:13,leadId:'Fz',referenceId:'ref',stateId:'rest',
  preprocessingId:'no-filter',inputUnit:'µV'};
const audio={...signal,sampleRateHz:240,maxRelativeDifference:.001,lowHz:20,highHz:100,taskId:'tonal-reference',inputUnit:'FS',pcmBits:16};
const region=new Uint8Array([0,1,1,0]);
const colors=(r=0)=>new Uint8Array([255,255,255,r,90,210,r,20,0,255,255,0]);
const wave=(a,freq)=>Float64Array.from({length:256},(_,i)=>a*Math.sin(2*Math.PI*i*freq/256));
const tone=(a,f)=>Float64Array.from({length:256},(_,i)=>a*Math.sin(2*Math.PI*i*f/240));
const close=(x,y,tolerance=1e-10)=>assert.ok(Math.abs(x-y)<=tolerance,x+' differs from '+y);

test('red channel uses only the explicitly selected patch, including a real zero',()=>{
  const receipt=measure('tongue',image,colors(),region);
  assert.equal(receipt.value,0);
  assert.equal(receipt.selected,2);
  assert.notEqual(receipt.maskHash,measure('tongue',image,colors(),region.with(1,0)).maskHash);
  for(const bad of [null,new Uint8Array(4),new Uint8Array([1,1,1,1]),region.with(1,255)]) {
    const failed=measure('tongue',image,colors(),bad);
    assert.equal(failed.reason,'invalid_region');
    assert(!Object.hasOwn(failed,'value'));
  }
});
test('frequency of strongest bin differs from fundamental and EEG band power excludes the upper boundary',()=>{
  const samples=tone(0.125,30).map((x,i)=>x+0.5*Math.cos(2*Math.PI*60*i/240));
  assert.equal(measure('audio',audio,samples).value,30);
  const mixed=wave(4,8).map((x,i)=>x+2*Math.sin(2*Math.PI*10*i/256)+12*Math.cos(2*Math.PI*13*i/256)+17);
  close(measure('eeg',eeg,mixed).value,10);
  close(measure('eeg',eeg,wave(1,16)).value,0);
  assert.equal(measure('eeg',eeg,wave(1,16)).unit,'µV²');
});
test('cannot infer units, process a flat or invalid window or silently choose between equal peaks',()=>{
  for(const [kind,settings,values,reason] of [
    ['eeg',{...eeg,inputUnit:'mV'},wave(1,8),'invalid_conditions'],
    ['eeg',{...eeg,leadId:''},wave(1,8),'invalid_conditions'],
    ['eeg',{...eeg,lowHz:8.1},wave(1,8),'invalid_conditions'],
    ['eeg',eeg,wave(2,8).with(10,NaN),'non_finite'],
    ['eeg',eeg,wave(2,8).slice(1),'invalid_window'],
    ['audio',audio,wave(0,8),'constant_signal'],
    ['audio',audio,wave(2,40),'saturated'],
    ['audio',audio,tone(0.2,40).map((x,i)=>x+0.2*Math.sin(2*Math.PI*i*42/240)),'unresolved_period'],
    ['audio',audio,tone(0.2,15),'unresolved_period'],
    ['audio',{...audio,maxRelativeDifference:null},tone(0.1,40),'invalid_conditions'],
  ]) {
    const failed=measure(kind,settings,values);
    assert.equal(failed.reason,reason);
    assert(!Object.hasOwn(failed,'value'));
  }
  assert.throws(()=>measure('rms',{},[]));
});

function fixedSnapshot() {
  const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
  const user={tenantId:'tenant',accountId:'reader'};
  const context={...scope,accountId:user.accountId,studyId:'study',planId:'plan'};
  const variables=Object.fromEntries(Object.entries({tongue:image,audio,eeg}).map(([k,conditions])=>
    [k,{...candidates[k],reviewStatus:'approved',reviewId:'review-'+k,conditions:{...conditions}}]));
  const plan={visits:['V1','V4'],variables};
  const roster=[],records=new Map();
  for(let n=1;n<=6;n++) {
    const subjectId='person-'+n,enrollmentId='enrollment-'+n,visits=[];
    for(const code of ['V4','V1']) {
      const followUp=code==='V4';
      if(n===2 && followUp) continue;
      const visitId=subjectId+'-'+code,sources=[];
      const receipts={
        tongue:measure('tongue',image,colors(followUp?12:0),region),
        audio:measure('audio',n===3&&followUp?{...audio,taskId:'different'}:audio,tone(.1,followUp?40:60)),
        eeg:measure('eeg',n===5&&followUp?{...eeg,referenceId:'different'}:eeg,wave(n===4&&followUp?0:followUp?2:4,10)),
      };
      for(const [modality,receipt] of Object.entries(receipts)) {
        if([3,4,6].includes(n) && modality==='tongue' && !followUp) continue;
        const key=visitId+'-'+modality;
        const ref={modality,registrationId:'reg-'+key,fileId:'file-'+key,auditId:'audit-'+key,
          sha256:requestHash(key),receiptHash:requestHash(receipt)};
        sources.push(ref);
        records.set(key,{...context,...ref,subjectId,enrollmentId,protocolVersionId:'p',visitId,
          visitVersion:3,visitCode:code,state:'committed',integrity:'current',decision:'allowed',
          qualityStatus:receipt.state==='measured'?'passed':'failed',reviewStatus:'approved',receipt,reviewId:variables[modality].reviewId});
      }
      visits.push({id:visitId,version:3,code,status:'completed',completionIntegrity:'current',sources});
    }
    roster.push({subjectId,enrollmentId,visits});
  }
  const release={...context,protocolVersionId:'p',decision:'allowed',status:'released',approvalStatus:'approved',
    approvalId:'approval',releaseId:'release',executionPolicyVersionId:'policy',
    consentViewHash:requestHash('synthetic-consent'),blindingViewHash:requestHash('synthetic-view'),
    roster,plan,rosterHash:requestHash(roster),planHash:requestHash(plan)};
  const tx={};
  const opts={tx,user,scope,studyId:context.studyId,planId:context.planId,
    readRelease:async()=>release,
    readCurrentSource:async(t,u,binding)=>{
      assert.equal(t,tx); assert.equal(u,user);
      return records.get(binding.visitId+'-'+binding.modality);
    }};
  return {opts,release,records};
}

test('pair by released subject and enrollment, distinguish missing visit, missing source, failed and incomparable',async t=>{
  const {opts}=fixedSnapshot();
  const result=await projectFeaturePairs(opts);
  t.diagnostic(JSON.stringify(result));
  assert.deepEqual(Object.values(result.counts).map(s=>s.paired),[2,4,3]);
  assert.equal(result.complete,1);
  for(const {total,paired,missing_visit,missing_file,failed,incomparable} of Object.values(result.counts)) {
    assert.equal(total,6);
    assert.equal(missing_visit,1);
    assert.equal(paired+missing_visit+missing_file+failed+incomparable,total);
  }
  const [one,two,three,four,five]=result.results;
  assert.equal(one.tongue.baseline,0);
  assert.equal(one.tongue.difference,12);
  assert.equal(one.audio.difference,-20);
  close(one.eeg.difference,-6);
  assert.equal(two.audio.status,'missing_visit');
  assert.equal(three.audio.status,'incomparable');
  assert.equal(four.eeg.status,'failed');
  assert.equal(four.eeg.followUp.reason,'constant_signal');
  assert.equal(three.tongue.status,'missing_file');
  assert.equal(five.eeg.status,'incomparable');
  assert(!JSON.stringify(result).includes('person-'));
  assert.deepEqual(await projectFeaturePairs({...opts,expectedHash:result.sourceHash}),result);
});
test('no default approval, no cross-context release or unsupported metrics, including for tenant admins',async()=>{
  for(const change of [
    f=>delete f.opts.readRelease,
    f=>delete f.opts.readCurrentSource,
    f=>f.release.status='revoked',
    f=>f.release.approvalStatus='revoked',
    f=>f.release.plan.variables.audio.reviewStatus='revoked',
    f=>f.release.decision='restricted',
    f=>f.release.accountId='other',
    f=>f.release.tenantId='other',
    f=>f.release.studyId='other',
    f=>f.release.plan.variables.eeg.operator='raw-technical-v1',
    f=>f.release.plan.variables.audio.unit='RMS',
    f=>f.release.plan.variables.tongue.reviewId=null,
  ]) {
    const f=fixedSnapshot();
    f.opts.user.isTenantAdmin=true;
    f.opts.readCurrentSource=()=>assert.fail('No source read allowed');
    change(f);
    await assert.rejects(projectFeaturePairs(f.opts),{code:'FEATURE_RELEASE_REQUIRED'});
  }
});
test('changed or wrongly bound source, invalid version, duplicate file or repeated person stops projection',async()=>{
  for(const change of [
    (r,s)=>s.subjectId='other', (r,s)=>s.enrollmentId='other', (r,s)=>s.visitId='other',
    (r,s)=>s.reviewId='other', (r,s)=>s.protocolVersionId='other', (r,s)=>s.visitVersion++,
    (r,s)=>s.receipt.value=25, (r,s)=>s.integrity='withdrawn', (r,s)=>s.qualityStatus='failed',
    r=>r.roster[0].visits[0].completionIntegrity='stale',
    r=>r.roster.push(r.roster[0]),
    r=>r.roster[0].visits.push(r.roster[0].visits[0]),
    r=>r.roster[0].visits[0].sources[0].sha256=r.roster[0].visits[1].sources[0].sha256,
  ]) {
    const f=fixedSnapshot();
    change(f.release,f.records.get('person-1-V4-tongue'));
    f.release.rosterHash=requestHash(f.release.roster);
    await assert.rejects(projectFeaturePairs(f.opts),{code:'FEATURE_SOURCE_CHANGED'});
  }
});
test('a per-file review or consent revoked after release blocks the entire response',async()=>{
  for(const field of ['decision','reviewStatus']) {
    const {opts,records}=fixedSnapshot();
    records.get('person-6-V1-audio')[field]='withdrawn';
    await assert.rejects(projectFeaturePairs(opts),{code:'FEATURE_RELEASE_REQUIRED'});
  }
});
test('re-reading a different released snapshot or a changed plan requires a new review',async()=>{
  const {opts,release}=fixedSnapshot();
  const {sourceHash}=await projectFeaturePairs(opts);
  release.releaseId='new-release';
  await assert.rejects(projectFeaturePairs({...opts,expectedHash:sourceHash}),{code:'FEATURE_SOURCE_CHANGED'});
  release.plan.visits.reverse();
  await assert.rejects(projectFeaturePairs(opts),{code:'FEATURE_SOURCE_CHANGED'});
});

// Controlled readers below exercise the service contract only. No test
// record is written to the review catalogue or treated as live approval.
function studyFixture(tx) {
  tx.$executeRaw=async()=>1;
  return {withResearchStudyTransaction:async(user,studyId,action,fn)=>{
    assert.equal(user.accountId,'reader');
    assert.equal(studyId,'study');
    assert.equal(action,'read');
    return fn(tx,{tenantId:'tenant',studyGroupId:'group',executionProjectId:'project'});
  }};
}

function calibrationSource(modality){
  const {conditions,samples,mask}={
    tongue:{conditions:image,samples:colors(0),mask:region},
    audio:{conditions:audio,samples:tone(.1,60)},
    eeg:{conditions:eeg,samples:wave(2,10)},
  }[modality];
  const receipt=measure(modality,conditions,samples,mask);
  const tx={},user={tenantId:'tenant',accountId:'reader'},phases=[];
  const source={registrationId:'reg',fileId:'file',auditId:'audit',sha256:requestHash(modality),
    acquisition:modality==='tongue'?{width:image.width,height:image.height}:{sampleRateHz:conditions.sampleRateHz},
    version:'raw-technical-v1',at:'2026-12-25T00:00:00Z'};
  const basis={studyId:'study',snapshotId:'snapshot',manifestHash:requestHash(source)};
  const row={subjectId:'p',visitId:'baseline',visitVersion:2,enrollmentId:'enrolled'};
  const variable=rawMetrics.find(r=>r.variable.modality===modality).variable;
  const manifest={...rawVersions,sourceKind:'raw_technical',visitCode:'BASELINE',variables:[variable],
    subjectCount:1,rows:[{...row,cells:[{key:variable.key,value:0.1,unit:variable.unit,missing:null,source}]}]};
  const analysis={async assertCurrent(t,u,_s,studyId,snapshotId,phase){
    assert.equal(t,tx);assert.equal(u,user);assert.equal(studyId,basis.studyId);assert.equal(snapshotId,basis.snapshotId);
    phases.push(phase);
    return {basis,manifest};
  }};
  const binding=structuredClone({...user,studyGroupId:'group',researchProjectId:'project',...row,
    selectionId:'selection',modality,basis,source});
  const review={...candidates[modality],conditions:structuredClone(conditions),
    inputHash:receipt.inputHash,maskHash:receipt.maskHash??null,receiptHash:requestHash(receipt),
    approvalId:'approval',operatorReviewId:'method',releaseId:'release'};
  const record={...review,decision:'allowed',approvalStatus:'approved',status:'released',
    approvalHash:requestHash({binding,...review})};
  const decoded={sourceSha256:source.sha256,samples,mask,pcmBits:conditions.pcmBits};
  let calls=0;
  const reviewed={
    readSelection:async(t,u)=>{assert.equal(t,tx);assert.equal(u,user);return record;},
    decodeSelection:async(u,b,hash)=>{
      calls++;assert.equal(u,user);assert.deepEqual(b,binding);assert.equal(hash,record.approvalHash);
      return decoded;
    },
  };
  const service=createFeatureSourceService({studies:studyFixture(tx),analysis,reviewed});
  const recompute=(extras={})=>service.recompute(user,'study',{registrationId:'reg',selectionId:'selection',snapshotId:'snapshot',...extras});
  return {recompute,reviewed,phases,record,decoded,receipt,source,decodedCount:()=>calls};
}

test('controlled calibration: read the frozen proof, recompute from samples and recheck before returning',async()=>{
  for(const modality of ['tongue','audio','eeg']){
    const c=calibrationSource(modality);
    const result=await c.recompute();
    assert.deepEqual(result,{state:'recomputed',featureReady:false,receipt:c.receipt,receiptHash:requestHash(c.receipt)});
    assert.deepEqual(c.phases,['dispatch','publish']);
    assert.equal(c.decodedCount(),1);
    assert(!JSON.stringify(result).includes('enrollmentId'));
  }
});

test('approval, parameters, original, cutout, decoded signal and result are bound independently',async()=>{
  for(const change of [
    f=>f.record.conditions.deviceId='other',
    f=>f.record.receiptHash=requestHash('different-result'),
    f=>f.record.approvalId='later-approval',
    f=>f.source.sha256=requestHash('other-file'),
    f=>f.record.maskHash=requestHash('other-mask'),
    f=>f.decoded.sourceSha256=requestHash('no-longer-current'),
    f=>f.decoded.samples=colors(9),
    f=>f.decoded.mask=new Uint8Array([0,1,0,0]),
  ]){
    const f=calibrationSource('tongue');
    change(f);
    await assert.rejects(f.recompute(),{code:'FEATURE_SOURCE_CHANGED'});
  }
  const a=calibrationSource('audio');
  a.decoded.pcmBits=24;
  await assert.rejects(a.recompute(),{code:'FEATURE_SOURCE_CHANGED'});
  const f=calibrationSource('eeg');
  await assert.rejects(f.recompute({decision:'allowed'}),{code:'RESEARCH_INPUT_INVALID'});
  await assert.rejects(f.recompute({registrationId:'not-in-release'}),{code:'FEATURE_RELEASE_REQUIRED'});
  f.record.approvalStatus='withdrawn';
  await assert.rejects(f.recompute(),{code:'FEATURE_RELEASE_REQUIRED'});
  assert.equal(f.decodedCount(),0);
});

test('withdrawn authority during decoding leaves no deliverable result',async()=>{
  const f=calibrationSource('audio');
  f.reviewed.decodeSelection=async()=>{f.record.status='withdrawn';return f.decoded;};
  await assert.rejects(f.recompute(),{code:'FEATURE_RELEASE_REQUIRED'});
  assert.deepEqual(f.phases,['dispatch','publish']);
});

test('paired checks re-read all completed visits and current registrations, including previously missing slots',async()=>{
  const {opts,release,records}=fixedSnapshot();
  const {tx,user,scope,studyId,planId}=opts;
  const visits=new Map();
  for(const person of release.roster)for(const v of person.visits)visits.set(v.id,{
    id:v.id,version:v.version,visitPlan:{code:v.code},protocolVersionId:'p',subject:{id:person.subjectId},
    enrollmentId:person.enrollmentId,scheduleState:'scheduled',status:'completed',completionIntegrity:'current',
  });
  const current=[...records.values()].map(r=>({
    id:r.registrationId,subject_id:r.subjectId,visit_id:r.visitId,enrollment_id:r.enrollmentId,
    protocol_id:r.protocolVersionId,modality_file_id:r.fileId,source_sha256:r.sha256,
    modality:r.modality,quality_audit_id:r.auditId,quality_state:'measured',
  }));
  tx.subjectVisit={findMany:async({where})=>{
    assert.equal(where.subjectId.in.length,6);
    assert.deepEqual(where.visitPlan.is.code.in,['V1','V4']);
    return [...visits.values()].map(v=>({id:v.id}));
  }};
  tx.$queryRaw=async()=>current;
  let allowed=true,opened=0;
  const service=createFeatureSourceService({
    studies:studyFixture(tx),mediaScopeKey:'synthetic',
    core:{authorize:async(t,u,s,id)=>{
      assert.equal(t,tx);assert.equal(u,user);assert.deepEqual(s,scope);assert.equal(id,studyId);
      if(!allowed)throw Error('FORBIDDEN');
    }},
    readVisit:async(t,u,s,id)=>{
      assert.equal(t,tx);assert.equal(u,user);assert.deepEqual(s,scope);return visits.get(id);
    },
    reviewed:{readRelease:async()=>{opened++;return release;},readCurrentSource:opts.readCurrentSource},
  });
  const project=(extra={})=>service.project(user,studyId,{planId,releaseId:'release',...extra});
  allowed=false;
  await assert.rejects(project(),/FORBIDDEN/);
  assert.equal(opened,0);
  allowed=true;
  await assert.rejects(project({releaseId:'wrong'}),{code:'FEATURE_RELEASE_REQUIRED'});
  assert.throws(()=>project({approvalStatus:'approved'}),{code:'RESEARCH_INPUT_INVALID'});
  const result=await project();
  assert.deepEqual(result,await projectFeaturePairs(opts));
  assert.equal(result.counts.audio.incomparable,1);
  assert.equal(result.counts.eeg.missing_visit,1);
  visits.set('person-2-V4',{id:'person-2-V4'});
  await assert.rejects(project(),{code:'FEATURE_SOURCE_CHANGED'});
  visits.delete('person-2-V4');
  visits.get('person-1-V1').version++;
  await assert.rejects(project(),{code:'FEATURE_SOURCE_CHANGED'});
  visits.get('person-1-V1').version--;
  current.push({...current[0],id:'new-upload'});
  await assert.rejects(project(),{code:'FEATURE_SOURCE_CHANGED'});
  current.pop();
  current[0].source_sha256=requestHash('changed');
  await assert.rejects(project(),{code:'FEATURE_SOURCE_CHANGED'});
});

test('released statistics retain the source, zero values and per-modality denominators without imputing variance',async()=>{
 const {pairedSummary}=await import('./feature-pairing.mjs');
 const cell=(baseline,followUp)=>({status:'paired',baseline,followUp,difference:followUp-baseline});
 const missing={status:'missing_file'};
 const stats=pairedSummary([{tongue:cell(0,22),audio:cell(200,250),eeg:missing},{tongue:cell(115,107),audio:missing,eeg:missing}],'source');
 assert.equal(stats.sourceHash,'source');
 assert.equal(stats.byModality.tongue.n,2);
 assert.equal(stats.byModality.tongue.baseline.mean,57.5);
 assert.deepEqual(stats.byModality.tongue.difference,{mean:7,sd:Math.sqrt(450)});
 assert.deepEqual(stats.byModality.audio.difference,{mean:50,sd:null});
 assert.deepEqual(stats.byModality.eeg.difference,{mean:null,sd:null});
});
