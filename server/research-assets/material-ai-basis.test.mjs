import {assertVerifiedReportSource} from './report-source.mjs';
import test from'node:test';import assert from'node:assert/strict';import{assetDigest}from'../../scripts/research-assets-registration-contract.mjs';import{deriveMaterialBasis,revalidateMaterialBasis,createMaterialAiBasisService,createMaterialReportReader}from'./material-ai-basis.mjs';
const p={tenantId:'t',studyGroupId:'g',researchProjectId:'p'},ref={studyId:'study',reportId:'report',version:1};
const source=()=>({artifact:{...p,id:ref.reportId,typeKey:'analysis_report',status:'released'},version:{id:'version',versionNo:1,contentMd:'# synthetic',contentHash:assetDigest('# synthetic')},basis:{studyId:'study',snapshotId:'snapshot'},source:{id:'run'}});
test('material identity derives only from a verified native source, not caller permission flags',()=>{
 const a=deriveMaterialBasis(p,ref,source());assert.match(a.basisKey,/^rhmab-[a-f0-9]{64}$/);
 for(const changed of [{artifact:{...source().artifact,status:'draft'}},{version:{...source().version,contentMd:'tampered'}},{basis:{...source().basis,studyId:'other'}},{artifact:{...source().artifact,tenantId:'other'}}])assert.throws(()=>deriveMaterialBasis(p,ref,{...source(),...changed}),e=>e.code==='ASSET_CATALOG_MATERIAL_AI_SOURCE_INVALID');
 assert.notEqual(deriveMaterialBasis(p,ref,{...source(),source:{id:'new-run'}}).materialManifestHash,a.materialManifestHash);
});
test('current revalidation locks the actual basis and refuses a revoked or absent basis',async()=>{
 const calls=[],c={basisReference:'rhmabe-event',materialBasisHash:'b'.repeat(64)},a={materialBasisKey:'rhmab-'+'c'.repeat(64),studyId:'study',sourceReportId:'report',sourceReportVersion:1,contentHash:'a'.repeat(64)};
 const tx={$queryRawUnsafe:async(sql,...values)=>{calls.push(sql);if(sql.includes('SELECT basis_key'))return[{basis_key:'rhmab-'+'c'.repeat(64)}];if(sql.includes('material_basis_matches'))return[{allowed:false}];return[];}};
 await assert.rejects(revalidateMaterialBasis(tx,p,a,c),e=>e.code==='ASSET_CATALOG_MATERIAL_AI_BASIS_REQUIRED');assert(calls.findIndex(s=>s.includes('advisory'))<calls.findIndex(s=>s.includes('material_basis_matches')));
 await assert.rejects(revalidateMaterialBasis(tx,p,a,{...c,basisReference:'browser-says-yes'}),e=>e.code==='ASSET_CATALOG_MATERIAL_AI_BASIS_REQUIRED');
});
test('review interface never accepts a browser body/hash/boolean as source proof',()=>{
 const service=createMaterialAiBasisService({withAccess:()=>assert.fail('must reject before access'),readNativeReport:()=>assert.fail('must not read')});
 const input={expectedRevision:0,reason:'Synthetic evidence reviewed',requestKey:'request_0001',rightsEvidence:'Synthetic only',evidenceRef:'synthetic'};
 for(const extra of [{material_ai_allowed:true},{contentHash:'a'.repeat(64)},{contentMd:'arbitrary'}])assert.throws(()=>service.approve({},ref,{...input,...extra}),e=>e.code==='ASSET_CATALOG_INPUT_INVALID');
});

const reviewed={...p,accountId:'reviewer',authVersion:1,permissions:['artifact.read','artifact.review']};
const released=()=>{
 const v=source();
 v.artifact={...v.artifact,ownerAccountId:'author',currentVersionNo:1,approvedVersionNo:1};
 v.version={...v.version,...p,artifactId:ref.reportId};
 return v;
};
const approval={expectedRevision:0,reason:'已核对合成报告',requestKey:'material_key_1',rightsEvidence:'合成试验',evidenceRef:'synthetic'};
const now=Date.parse('2026-12-28T00:00:00Z');
function serviceFixture({prior,read=()=>released()}={}){
 const writes=[],events=[],reads=[];
 const tx={auditLog:{createMany:async data=>events.push(data)},
  $queryRawUnsafe:async(sql,...vals)=>{
   if(sql.includes('advisory'))return [];
   if(sql.includes('request_key')){
    const row=writes.find(w=>w[5]===vals[0]&&w[16]===vals[1]&&w[19]===vals[2]);
    return row?[{id:row[0],revision:row[2],decision:row[3],basis_hash:row[15],request_hash:row[20],expires_at:row[23]}]:[];
   }
   if(sql.includes('jsonb_build_array'))return [{hash:'a'.repeat(64)}];
   if(sql.includes('ORDER BY revision'))return prior?[prior]:[];
   if(sql.includes('WHERE id=$1 AND tenant_id='))return prior?.id===vals[0]?[prior]:[];
   assert.fail(sql);
  },
  $executeRawUnsafe:async(sql,...args)=>{assert.match(sql,/INSERT INTO rh_asset.material_ai_basis_event/);writes.push(args);}
 };
 const reader=createMaterialReportReader(async(db,actor,scope,studyId,reportId)=>{
  assert.equal(db,tx);assert.equal(actor,reviewed);assert.deepEqual(scope,p);
  assert.equal(studyId,ref.studyId);assert.equal(reportId,ref.reportId);
  reads.push(actor.accountId);return read(reads.length);
 });
 const service=createMaterialAiBasisService({withAccess:async(user,permission,fn)=>{
  assert.equal(permission,'artifact.review');
  if(!user.permissions.includes(permission))throw Object.assign(Error('denied'),{status:403});
  return fn(tx,user);
 },readNativeReport:reader,now:()=>now});
 return {service,writes,events,reads};
}
test('material reviewer reads only the current fixed reference without gaining owner registration or personal AI consent',async()=>{
 const {service,writes,events,reads}=serviceFixture();
 const author={...reviewed,accountId:'author',permissions:['artifact.read']};
 await assert.rejects(service.status(author,ref),e=>e.status===403);
 await assert.rejects(service.approve(author,ref,approval),e=>e.status===403);
 assert.equal(reads.length,0);
 assert.deepEqual(await service.status(reviewed,ref),{studyId:'study',material:{reportId:'report',version:1,state:'pending',revision:0,canApprove:true,canRevoke:false,expiresAt:null}});
 const result=await service.approve(reviewed,ref,approval);
 assert.equal(result.decision,'approve');assert.equal(result.revision,1);
 assert.equal(writes.length,1);assert.equal(events.length,1);
 assert.equal(events[0].data[0].accountId,reviewed.accountId);
 assert.equal(writes[0][16],reviewed.accountId);
 assert.deepEqual(reads,['reviewer','reviewer','reviewer']);
 assert.deepEqual(await service.approve(reviewed,ref,approval),result);
 assert.equal(writes.length,1);
 await assert.rejects(service.approve(reviewed,ref,{...approval,reason:'不同意见'}),e=>e.code==='ASSET_CATALOG_REQUEST_KEY_CONFLICT');
 assert.throws(()=>assertVerifiedReportSource(released(),reviewed,{...ref,contentHash:released().version.contentHash}));
});
test('material requires same study and released, approved native version, failing closed when the locked source changed',async()=>{
 for(const mutate of [
  v=>v.artifact.ownerAccountId=null,v=>v.artifact.currentVersionNo=2,v=>v.artifact.approvedVersionNo=2,
  v=>v.artifact.status='draft',v=>v.artifact.tenantId='foreign',v=>v.version.researchProjectId='foreign',
  v=>v.version.artifactId='other',v=>v.basis.studyId='other',v=>v.version.contentMd='altered'
 ]){
  const {service,writes}=serviceFixture({read:()=>{const v=released();mutate(v);return v;}});
  await assert.rejects(service.status(reviewed,ref),e=>e.status===409);
  await assert.rejects(service.approve(reviewed,ref,approval),e=>e.status===409);
  assert.equal(writes.length,0);
 }
 const {service,writes}=serviceFixture({read:n=>({...released(),source:{id:'run'+n}})});
 await assert.rejects(service.approve(reviewed,ref,approval),e=>e.status===409);
 assert.equal(writes.length,0);
});
test('only active approvals expose the event locator, and approval must not refresh an active or expired window',async()=>{
 const base={id:'rhmabe-test',revision:1,decision:'approve',evidence:'synthetic',evidence_ref:'fixture',expires_at:new Date(now+30000)};
 for(const [prior,state] of [[base,'approved'],[{...base,decision:'revoke'},'revoked'],[{...base,expires_at:new Date(now-1)},'expired']]){
  const {service,writes}=serviceFixture({prior});
  const {material}=await service.status(reviewed,ref);
  assert.equal(material.state,state);
  assert.equal('eventId' in material,state==='approved');
  assert.equal('rightsEvidence' in material,state==='revoked');
  if(state!=='revoked')await assert.rejects(service.approve(reviewed,ref,{...approval,expectedRevision:1}),e=>e.status===409);
  assert.equal(writes.length,0);
 }
});
test('independent withdrawal checks revision and project, permits stale source reduction and never duplicates the audit record',async()=>{
 const prior={id:'rhmabe-approved',basis_key:'rhmab-'+'a'.repeat(64),revision:2,decision:'approve',starts_at:new Date(now-10000),expires_at:new Date(now+30000),
  study_id:ref.studyId,source_report_id:ref.reportId,source_report_version:ref.version,content_hash:released().version.contentHash,material_manifest_hash:'a'.repeat(64),
  rights_evidence:{summary:'合成试验'},evidence_ref:'synthetic',basis_hash:'b'.repeat(64)};
 const {service,writes,events}=serviceFixture({prior,read:()=>assert.fail('withdrawal must remain possible after correction')});
 const input={reason:'撤销合成用途',expectedRevision:2,requestKey:'withdraw_0001'};
 await assert.rejects(service.revoke({...reviewed,permissions:['artifact.read']},prior.id,input),e=>e.status===403);
 await assert.rejects(service.revoke(reviewed,'rhmabe-other',input),e=>e.status===404);
 await assert.rejects(service.revoke(reviewed,prior.id,{...input,expectedRevision:1}),e=>e.status===409);
 const result=await service.revoke(reviewed,prior.id,input);
 assert.equal(result.decision,'revoke');assert.equal(result.revision,3);
 assert.deepEqual(await service.revoke(reviewed,prior.id,input),result);
 assert.equal(writes.length,1);assert.equal(events.length,1);
 assert.equal(events[0].data[0].action,'researchhub.material_ai_revoke');
 assert.equal(events[0].data[0].target,prior.source_report_id);
});
