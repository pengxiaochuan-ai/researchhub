import test from 'node:test';
import assert from 'node:assert/strict';
import {stageReaders,createStageOutputs} from './stage-outputs.mjs';
import {assetSummary,verifyStage} from '../../src/study-outputs.js';

const user={tenantId:'tenant',accountId:'actor',authVersion:3};
const studyId='study';
const ctx={tenantId:'tenant',studyGroupId:'group',executionProjectId:'project',studyId};
const scope={studyGroupId:'group',researchProjectId:'project'};
const s={tenantId:'tenant',...scope};
const tx={$queryRaw(){}};
const plan={id:'a',content_hash:'hash',definition:{}},review={id:'review',sequence:1};
const headers={'x-study-group-id':'group','x-research-project-id':'project','x-researchhub-actor':'actor','x-researchhub-auth-version':'3'};
const forbidden={status:403};

test('S01 reuses only successful form projections within one transaction, plan and review',async()=>{
 let calls=0;
 const core={async project(){if(++calls===1)throw Error('interrupted');return calls;}};
 const request=()=>stageReaders({tx,ctx,user,studyId,core}).scopedCore;
 const project=(reader,p=plan,r=review,phase='snapshot')=>reader.project(tx,user,s,studyId,p,r,phase);
 const first=request();
 await assert.rejects(project(first),/interrupted/);
 assert.equal(await project(first),2);
 assert.equal(await project(first,plan,review,'export'),2);
 assert.equal(await project(first,{...plan,id:'b'}),3);
 assert.equal(await project(first,{...plan,content_hash:'updated'}),4);
 assert.equal(await project(first,plan,{...review,id:'next'}),5);
 assert.equal(await project(first,plan,{...review,sequence:2}),6);
 assert.equal(await project(request()),7);
});

test('S01 checks actor, scope, read mode, transaction and cancellation even on a hit',async()=>{
 const abort=new AbortController();
 const {local,prisma,scopedCore}=stageReaders({tx,ctx,user,studyId,signal:abort.signal,core:{project:()=>1}});
 const read=(t=tx,u=user,b=s,id=studyId,phase='snapshot')=>scopedCore.project(t,u,b,id,plan,review,phase);
 assert.equal(await read(),1);
 for(const key of Object.keys(user))await assert.rejects(read(tx,{...user,[key]:'other'}),forbidden);
 for(const key of Object.keys(s))await assert.rejects(read(tx,user,{...s,[key]:'other'}),forbidden);
 await assert.rejects(read({}),forbidden);
 await assert.rejects(read(tx,user,s,'other'),forbidden);
 await assert.rejects(read(tx,user,s,studyId,'write'),forbidden);
 const identity=t=>t;
 assert.equal(prisma.forTenant('tenant','group','project'),tx);
 assert.equal(prisma.withTenantTransaction('tenant','group','project',identity),tx);
 assert.throws(()=>prisma.forTenant('other','group','project'),forbidden);
 assert.throws(()=>prisma.withTenantTransaction('tenant','group','other',identity),forbidden);
 assert.equal(await local.withResearchStudyTransaction(user,studyId,'read',identity),tx);
 await assert.rejects(local.withResearchStudyTransaction(user,studyId,'write',identity),forbidden);
 await assert.rejects(local.resolveResearchStudyInTransaction({},user,studyId,'read'),forbidden);
 abort.abort();
 await assert.rejects(read(),{status:499});
});

test('S01 checks binding before even returning dedicated archive routing',async()=>{
 let called=0;
 const studies={withResearchStudyTransaction(u,id,mode,fn,options){
  assert.deepEqual([u,id,mode,options],[user,studyId,'read',{includeOfficial:true}]);
  return fn(tx,ctx);
 }};
 const outputs=createStageOutputs({studies,admission:{matches(){called++;return true;}}});
 for(const key of Object.keys(headers))await assert.rejects(outputs({user,headers:{...headers,[key]:'other'}},studyId),forbidden);
 assert.equal(called,0);
 assert.deepEqual(await outputs({user,headers},studyId),{separate:true});
 assert.equal(called,1);
});

test('S01 rejects foreign or malformed stage summaries before rendering',()=>{
 const value={scope,studyId,viewer:{accountId:'actor',authVersion:3}};
 assert.equal(verifyStage(value,studyId,scope,'actor',3),value);
 for(const args of [['other',scope,'actor',3],[studyId,{...scope,researchProjectId:'b'},'actor',3],
  [studyId,scope,'other',3],[studyId,scope,'actor',4]])assert.throws(()=>verifyStage(value,...args));
 assert.match(assetSummary({total:1,state:'approved'},scope).text,/已审核/);
 for(const bad of [{total:0,state:'draft'},{total:1,state:'unknown'},{total:1.2,state:'approved'}])
  assert.throws(()=>assetSummary(bad,scope));
});
