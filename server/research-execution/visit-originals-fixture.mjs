import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createResearchStudiesController} from '../research-studies/controller.mjs';

// Used only inside withFeatureFlowFixture's synthetic rollback transaction.
export function createOriginalVisitCheck({interrupt=false}={}){
 let completed=0,controller;
 return async (f,visitId)=>{
  const origin='http://127.0.0.1:19501',scope={product:'researchhub',allowedTenantIds:[f.id.tenant],deploymentId:'hub',enabledWorkerKinds:[]};
  if(!controller){
   const {require,load}=runtimeDependencies();
   const Controller=createResearchStudiesController({require,load,prisma:f.prisma,scope,origin,storage:f.storage});
   controller=new Controller();
  }
  const call=(user,action='visitRead',body)=>controller[action]({user,headers:{origin,'content-type':'application/json'}},
   {setHeader(){}},body,{id:f.studyId,visitId},{});
  const command={requestKey:randomUUID(),expectedVersion:1};
  const {visit:collector}=await call(f.owner);
  assert.equal(collector.capabilities.canComplete,false);
  assert.deepEqual(Object.values(collector.originals),['verified','verified','verified']);
  const {visit}=await call(f.admin);
  assert.equal(visit.capabilities.canComplete,true);
  assert.equal(await f.tx.visitRequirementFulfillment.count({where:{subjectVisitId:visitId,visitRequirement:{kind:'modality_file'},status:'satisfied'}}),0);
  if(interrupt&&completed===0){
   const original=await f.tx.modalityFile.findFirstOrThrow({where:{subjectVisitId:visitId,modality:'tongue'}});
   const change=data=>f.tx.modalityFile.update({where:{id:original.id},data});
   await change({kind:'preprocessed'});
   assert.ok(Object.values((await call(f.admin)).visit.originals).includes('missing'));
   await assert.rejects(call(f.admin,'visitComplete',command),error=>error.getStatus?.()===409);
   const {hubTechnicalQuality,...meta}=original.meta;
   await change({kind:'raw',meta});
   assert.ok(Object.values((await call(f.admin)).visit.originals).includes('quality'));
   await assert.rejects(call(f.admin,'visitComplete',command),error=>error.getStatus?.()===409);
   await change({meta:original.meta});
   const stat=f.storage.statObject;
   f.storage.statObject=async()=>{throw Error('no object');};
   assert.equal((await call(f.admin)).visit.capabilities.canComplete,false);
   await assert.rejects(call(f.admin,'visitComplete',command),error=>error.getStatus?.()===409);
   f.storage.statObject=stat;
  }
  if(interrupt&&completed===1){
   const original=await f.tx.modalityFile.findFirstOrThrow({where:{subjectVisitId:f.subjects[0].visitId,modality:'tongue'}});
   await f.tx.modalityFile.update({where:{id:original.id},data:{createdBy:f.admin.accountId}});
   assert.deepEqual(Object.values((await call(f.admin)).visit.originals),['collector','collector','collector']);
   await assert.rejects(call(f.admin,'visitComplete',command),error=>error.getStatus?.()===409);
   await f.tx.modalityFile.update({where:{id:original.id},data:{createdBy:original.createdBy}});
  }
  const result=await call(f.admin,'visitComplete',command);
  assert.equal(result.visit.completionIntegrity,'current');
  assert.equal(result.visit.status,'completed');
  assert.equal((await call(f.admin,'visitComplete',command)).visit.version,result.visit.version);
  const current=await f.tx.subjectVisit.findUnique({where:{id:visitId}});
  const refs=current.evidenceRefs.filter(r=>r.type==='modality_file');
  assert.deepEqual(refs.map(r=>r.modality).sort(),['audio','eeg','tongue']);
  if(interrupt&&completed===0){
   refs[0].sha256='0'.repeat(64);
   await f.tx.subjectVisit.update({where:{id:visitId},data:{evidenceRefs:current.evidenceRefs}});
   const stale=(await call(f.admin)).visit;
   assert.equal(stale.completionIntegrity,'requires_review');
   assert.equal(stale.capabilities.canReverify,true);
   const verified=await call(f.admin,'visitReverify',{requestKey:randomUUID(),reason:'合成原件核验',expectedVersion:stale.version});
   assert.equal(verified.visit.completionIntegrity,'current');
   assert.deepEqual(verified.visit.actualCompletedAt,result.visit.actualCompletedAt);
  }
  completed++;
 };
}
