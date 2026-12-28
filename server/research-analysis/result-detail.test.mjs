import test from 'node:test';
import assert from 'node:assert/strict';
import {bindRunSource,createRunDetail} from './result-detail.mjs';
const studyId='study',tx={},user={tenantId:'t',accountId:'a',authVersion:3};
const ctx={tenantId:'t',studyId,executionProjectId:'p',studyGroupId:'g'};
const scope={tenantId:'t',researchProjectId:'p',studyGroupId:'g'};
const basis={snapshotId:'snap',studyId,manifestHash:'verified',planReviewId:'review'};
const snapshot={basis,manifest:{rowCount:2}};
const run={studyId,id:'run',inputSummary:{studyId,snapshotId:'snap'},dataSources:{analysisBasis:{...basis}}};
const conflict={status:409,code:'ANALYSIS_BASIS_STALE'};
function reader(assertCurrent=async()=>snapshot){return bindRunSource({tx,ctx,user,studyId,assertCurrent});}
const args=[tx,user,scope,studyId,'snap','snapshot'];

test('S06 only returns the current snapshot revalidated by this read, scoped to the exact run',async()=>{
 let calls=0;
 const local=reader(async(...input)=>{assert.deepEqual(input,args);calls++;return snapshot;});
 assert.throws(()=>local.detail(run,'run'),conflict);
 await local.capture(...args);
 assert.deepEqual(local.detail(run,'run'),{...run,verifiedSnapshot:snapshot});
 assert.equal(calls,1);
 assert.throws(()=>reader().detail(run,'run'),conflict);
 assert.throws(()=>local.detail(run,'other'),conflict);
 for(const field of Object.keys(basis)){
  const changed=structuredClone(run);changed.dataSources.analysisBasis[field]='changed';
  assert.throws(()=>local.detail(changed,'run'),conflict);
 }
});

test('S06 rejects an unbound actor, role version, transaction, study, project or snapshot',async()=>{
 for(const [idx,object] of [[0,{}],[3,'elsewhere'],[4,'wrong'],[5,'publish'],
  ...[user,scope].flatMap((o,i)=>Object.keys(o).map(k=>[i+1,{...o,[k]:'other'}]))]){
  const a=args.slice();a[idx]=object;
  const local=reader();
  await assert.rejects(local.capture(...a),conflict);
  assert.throws(()=>local.detail(run,'run'),conflict);
 }
 const denied=reader(async()=>{throw Object.assign(Error('revoked'),{status:403});});
 await assert.rejects(denied.capture(...args),{status:403});
 assert.throws(()=>denied.detail(run,'run'),conflict);
});

test('S06 interrupted request does not start a nested read',async()=>{
 const studies={withResearchStudyTransaction:async(u,id,op,fn,options)=>{
  assert.deepEqual([u,id,op,options],[user,studyId,'read',{includeOfficial:true}]);
  return fn(tx,ctx);
 }};
 const read=createRunDetail({studies,createMethods:()=>assert.fail()});
 await assert.rejects(read(user,studyId,'run',AbortSignal.abort()),{status:499});
});
