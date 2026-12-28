import test from 'node:test';import assert from 'node:assert/strict';
import {createT17Reports} from './t17-reports.mjs';import {reportDigest} from './t17-report-content.mjs';
const user={tenantId:'tenant',accountId:'actor',authVersion:0},context={tenantId:'tenant',studyGroupId:'group',executionProjectId:'project',studyId:'study',studyTitle:'Current authorized synthetic Study'};
function fixture(){let title=context.studyTitle;const tx={$executeRaw:async()=>1,account:{findFirst:async()=>({id:user.accountId,tenantId:user.tenantId,status:'active',authVersion:0,isTenantAdmin:true,role:'tenant_admin',tenant:{status:'active'}})},researchArtifact:{findMany:async()=>[]}},studies={withResearchStudyTransaction:async(u,id,action,fn)=>{assert.equal(id,'study');assert.equal(action,'read');return fn(tx,{...context,studyTitle:title});}},contentMd='Explicit synthetic contract text';
 const api=createT17Reports({studies,analysis:{assertCurrent:async()=>{}},storage:{available:false},load:()=>()=>{},deploymentScope:{},reportAdapter:{sourceField:'runId',schemaVersion:'test-only-context-adapter',readSource:async()=>({source:{id:'run'},basis:{snapshotId:'snapshot'}}),buildContent:()=>({title:'Fixed synthetic preview',contentMd,contentHash:reportDigest(contentMd),sourceSnapshotHash:'b'.repeat(64)}),blockSourceId:b=>b.runId,presentSource:(source,basis)=>({runId:source.id,snapshotId:basis.snapshotId})}});return{api,setTitle:v=>title=v};}
test('WF12 current Study name appears in read metadata without changing the fixed preview text or its CAS digest',async()=>{const f=fixture(),a=await f.api.preview(user,'study',{runId:'run'});assert.equal(a.studyTitle,context.studyTitle);assert.equal((await f.api.list(user,'study')).studyTitle,context.studyTitle);f.setTitle('Current renamed synthetic Study');const b=await f.api.preview(user,'study',{runId:'run'});assert.equal(b.studyTitle,'Current renamed synthetic Study');assert.equal(a.contentMd,b.contentMd);assert.equal(a.contentHash,b.contentHash);assert.equal(a.previewHash,b.previewHash);});
test('WF12 old internal fixtures lacking optional context do not fabricate a Study name',async()=>{const f=fixture();f.setTitle(undefined);const v=await f.api.preview(user,'study',{runId:'run'});assert.equal(Object.hasOwn(v,'studyTitle'),false);});

test('S10 reads the four displayed capabilities from one fresh active membership, separate from the report guard',async()=>{
 let checks=0,memberships=0,buttons=['artifact.read','artifact.review','artifact.export'];
 const tx={
  $executeRaw:async()=>1,
  account:{findFirst:async()=>{checks++;return {id:user.accountId,authVersion:0,tenant:{status:'active'},role:'member',isTenantAdmin:false};}},
  studyGroupMembership:{findFirst:async({where})=>{
   assert.equal(where.studyGroupId,context.studyGroupId);assert.equal(where.accountId,user.accountId);
   memberships++;return {role:{key:'member',menuPermissions:['artifacts'],buttonPermissions:buttons}};
  }},
  researchArtifact:{findMany:async()=>[]}
 };
 const studies={withResearchStudyTransaction:async(u,id,mode,fn)=>fn(tx,context)};
 const api=createT17Reports({studies,analysis:{assertCurrent:async()=>{}},load:()=>()=>{}});
 const read=async()=>(await api.list(user,'study')).capabilities;
 assert.deepEqual(await read(),{canCreate:false,canReview:true,canRelease:false,canExport:true});
 assert.deepEqual([checks,memberships],[2,2]);
 buttons=['artifact.read','artifact.create'];
 assert.deepEqual(await read(),{canCreate:true,canReview:false,canRelease:false,canExport:false});
 assert.deepEqual([checks,memberships],[4,4]);
 buttons=['artifact.create'];
 await assert.rejects(read(),{code:'REPORT_FORBIDDEN'});
 await assert.rejects(api.list({...user,authVersion:1},'study'),{code:'REPORT_AUTHORIZATION_REVOKED'});
});
