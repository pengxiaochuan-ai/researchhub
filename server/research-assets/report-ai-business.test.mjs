import test from'node:test';import assert from'node:assert/strict';
import{assetDigest}from'../../scripts/research-assets-registration-contract.mjs';
import{deriveMaterialBasis}from'./material-ai-basis.mjs';
import{createBusinessReportAiService}from'./report-ai-business.mjs';
const p={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project',accountId:'actor',authVersion:0,identityRevision:'a'.repeat(64)};
function fixture({reviewer=false,missing=false,materialRow}={}){
 let clock=Date.parse('2026-11-19T00:00:00Z'),allowed=false,body='# Synthetic report\n\nSource provenance from three synthetic rows.\n',events=[],audits=[];
 const hash=assetDigest(body),id='rhab-test',basisHash='b'.repeat(64),r={ownerAccountId:p.accountId,kind:'publication',workingVersionNo:2,approvedVersionNo:2,workingState:'approved',deletedAt:null},policy={version:2,sourceKind:'artifact',sourceBindings:[{kind:'artifact',id:'report',version:1,contentHash:hash}],sourceValid:true,artifactVersionId:'fixed',contentHash:hash,policyHash:'d'.repeat(64),metadata:{title:'Synthetic report'}};
 const value={artifact:{id:'report',...p,typeKey:'analysis_report',status:'released'},version:{id:'native-version',versionNo:1,contentMd:body,contentHash:hash},basis:{studyId:'study',snapshotId:'snapshot'},source:{id:'run'}};
 const {basisKey}=deriveMaterialBasis(p,{studyId:'study',reportId:'report',version:1},value);
 const tx={auditLog:{create:async({data})=>{audits.push(data);return{id:'audit-'+audits.length};}},researchArtifactVersion:{findFirst:async()=>({contentMd:body,contentHash:hash})},$queryRawUnsafe:async(sql,...args)=>{
  if(sql.startsWith('SELECT id FROM rh_research'))return[{id:'study'}];
  if(sql.includes('pg_advisory_xact_lock'))return[];
  if(sql.startsWith('SELECT id,basis_hash')&&missing)throw Object.assign(new Error('relation missing'),{code:'P2010',meta:{code:'42P01'}});
  if(sql.startsWith('SELECT id,basis_hash')&&materialRow)return[materialRow];
  if(sql.startsWith('SELECT id,basis_hash'))return allowed?[{revision:1,id:'rhmabe-current',basis_hash:basisHash,decision:'approve',expires_at:new Date(clock+86400000)}]:[];
  if(sql.startsWith('SELECT basis_key'))return[{basis_key:basisKey}];
  if(sql.includes('material_basis_matches'))return[{allowed}];
  if(sql.includes('ai_use_consent_event'))return sql.includes('request_key=')?events.filter(e=>e.request_key===args[2]):events.slice(-1);
  throw Error('Unexpected SQL '+sql);
 },$executeRawUnsafe:async(sql,...a)=>{assert.match(sql,/INSERT INTO rh_asset.ai_use_consent_event/);const fields=['id','tenant_id','study_group_id','research_project_id','study_id','asset_id','version_no','account_id','provider_scope','purpose','consent_revision','event_kind','content_hash','policy_hash','source_report_id','source_report_version','material_basis_ref','material_basis_hash','starts_at','expires_at','request_key','request_hash','audit_id'];events.push({...Object.fromEntries(fields.map((k,i)=>[k,a[i]])),material_ai_allowed:true});return 1;}};
 const service=createBusinessReportAiService({withAccess:(_user,permission,run)=>{assert.equal(permission,'artifact.read');return run(tx,{...p,permissions:reviewer?['artifact.read','artifact.review']:['artifact.read']});},assertSources:async()=>true,readSource:async()=>({value,target:{reportId:'report',studyId:'study',version:1,contentHash:hash}}),loadRecords:async()=>[{registry:r,policies:[policy]}],now:()=>clock});
 return{service,id,r,policy,events,audits,value,setAllowed:v=>allowed=v,setBody:v=>body=v,advance:ms=>clock+=ms};
}
const grant=n=>({action:'grant',expectedConsentRevision:n,requestKey:'synthetic_grant_'+n}),revoke={action:'revoke',expectedConsentRevision:1,requestKey:'synthetic_revoke_1'};
test('no material approval means no personal grant, retrieval or model result',async()=>{const f=fixture();const s=await f.service.status({},f.id,2);assert.equal(s.canGrant,false);assert.equal(s.canGenerate,false);assert.equal(s.providerStatus,'not_enabled');await assert.rejects(f.service.consent({},f.id,2,grant(0)),e=>e.code==='ASSET_CATALOG_MATERIAL_AI_BASIS_REQUIRED');assert.equal(f.events.length,0);await assert.rejects(f.service.search({},f.id,2,{question:'Source provenance'}),e=>e.status===403);});
test('explicit grant binds real fixed body; revoked material invalidates saved evidence and cited fragment',async()=>{const f=fixture();f.setAllowed(true);assert.equal((await f.service.status({},f.id,2)).canGrant,true);const c=await f.service.consent({},f.id,2,grant(0));assert.equal(c.state,'active');assert.equal(f.events.length,1);assert.equal(f.audits.length,1);assert.deepEqual(await f.service.consent({},f.id,2,grant(0)),c);assert.equal(f.events.length,1);const pack=await f.service.reader.search({},{assetId:f.id,version:2,question:'Source provenance'});assert.equal(pack.status,'ready');await f.service.reader.revalidate({},pack);f.setAllowed(false);await assert.rejects(f.service.reader.revalidate({},pack),e=>e.status===403);const e=pack.evidence[0];await assert.rejects(f.service.fragment({},f.id,2,{fragmentId:e.id,quoteHash:e.quoteHash,startLine:e.startLine,endLine:e.endLine}),x=>x.status===403);assert.equal(f.events.length,1);});
test('regrant is explicit, preserves first window and cannot extend expiry',async()=>{const f=fixture();f.setAllowed(true);const c1=await f.service.consent({},f.id,2,grant(0));await f.service.consent({},f.id,2,revoke);assert.equal((await f.service.status({},f.id,2)).canSearch,false);f.advance(1000);const c3=await f.service.consent({},f.id,2,grant(2));assert.equal(c3.startsAt,c1.startsAt);assert.equal(c3.expiresAt,c1.expiresAt);assert.equal(f.events.length,3);const found=await f.service.search({},f.id,2,{question:'Source provenance'});assert.equal(found.generated,false);assert.equal(found.providerStatus,'not_enabled');f.advance(7*86400000);await assert.rejects(f.service.search({},f.id,2,{question:'Source provenance'}),e=>e.status===403);});
test('non-owner, source substitution and altered stored text refuse without consent writes',async()=>{for(const change of [f=>f.r.ownerAccountId='someone_else',f=>f.policy.sourceBindings[0].id='other_report',f=>f.setBody('Tampered')]){const f=fixture();f.setAllowed(true);change(f);await assert.rejects(f.service.consent({},f.id,2,grant(0)),e=>[403,409].includes(e.status));assert.equal(f.events.length,0);assert.equal(f.audits.length,0);}});
test('only a current reviewer receives the native report version and approval controls, never an automatic grant',async()=>{
 const read=fixture(),review=fixture({reviewer:true});
 assert.deepEqual((await read.service.status({},read.id,2)).material,{state:'pending'});
 const pending=await review.service.status({},review.id,2);
 assert.deepEqual(pending.material,{state:'pending',revision:0,reportId:'report',version:1,canApprove:true,canRevoke:false,expiresAt:null});
 assert.equal(pending.canGrant,false);
 read.setAllowed(true);review.setAllowed(true);
 assert.deepEqual((await read.service.status({},read.id,2)).material,{state:'approved'});
 const approved=await review.service.status({},review.id,2);
 assert.equal(approved.material.canApprove,false);assert.equal(approved.material.canRevoke,true);
 assert.equal(approved.material.eventId,'rhmabe-current');assert.equal(approved.canGrant,true);assert.equal(approved.canSearch,false);
 assert.equal(review.events.length,0);
 await review.service.consent({},review.id,2,grant(0));
 assert.equal((await review.service.status({},review.id,2)).canSearch,true);
 const pack=await review.service.search({},review.id,2,{question:'Source provenance'}),e=pack.evidence[0];
 const fragment=await review.service.fragment({},review.id,2,{fragmentId:e.id,quoteHash:e.quoteHash,startLine:e.startLine,endLine:e.endLine});
 assert.equal(fragment.quoteHash,e.quoteHash);assert.equal(fragment.id,e.id);
});
test('revoked evidence is fixed for reapproval by a reviewer, expiry blocks approval and missing storage fails closed',async()=>{
 const materialRow={revision:2,id:'rhmabe-2',decision:'revoke',evidence:'Synthetic only',evidence_ref:'ref',expires_at:new Date('2026-11-20T00:00:00Z')};
 const f=fixture({materialRow,reviewer:true}),read=fixture({materialRow});
 assert.deepEqual((await read.service.status({},read.id,2)).material,{state:'revoked'});
 const status=await f.service.status({},f.id,2);
 assert.equal(status.canGrant,false);assert.equal(status.material.canApprove,true);assert.equal(status.material.rightsEvidence,'Synthetic only');assert.equal(status.material.evidenceRef,'ref');
 f.advance(86400000);
 const expired=await f.service.status({},f.id,2);
 assert.equal(expired.material.state,'expired');assert.equal(expired.material.canApprove,false);assert.equal(expired.material.rightsEvidence,undefined);
 const missing=fixture({missing:true,reviewer:true});
 await assert.rejects(missing.service.status({},missing.id,2),e=>e.status===503&&e.code==='ASSET_CATALOG_REPORT_AI_UNAVAILABLE');
 assert.equal(missing.events.length,0);
});
test('an unchanged report body cannot reuse a consent bound to a replaced source manifest',async()=>{
 const f=fixture();f.setAllowed(true);
 await f.service.consent({},f.id,2,grant(0));
 const {evidence:[e]}=await f.service.search({},f.id,2,{question:'Source provenance'});
 f.value.source.id='replacement-run';
 assert.equal((await f.service.status({},f.id,2)).canSearch,false);
 await assert.rejects(f.service.search({},f.id,2,{question:'Source provenance'}),x=>x.status===403);
 await assert.rejects(f.service.fragment({},f.id,2,{fragmentId:e.id,quoteHash:e.quoteHash,startLine:e.startLine,endLine:e.endLine}),x=>x.status===403);
});
