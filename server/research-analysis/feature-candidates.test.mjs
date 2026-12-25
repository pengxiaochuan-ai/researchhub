import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestHash} from '../research-studies/contract.mjs';
import {candidates,measureFeatureCandidate as measure} from './feature-candidates.mjs';
import {projectFeaturePairs} from './feature-pairing.mjs';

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
