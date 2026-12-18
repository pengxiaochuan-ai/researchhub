import test from'node:test';import assert from'node:assert/strict';
import{assetDigest}from'../../scripts/research-assets-registration-contract.mjs';
import{deriveMaterialBasis}from'./material-ai-basis.mjs';
import{createBusinessReportAiService}from'./report-ai-business.mjs';
const p={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project',accountId:'actor',authVersion:0,identityRevision:'a'.repeat(64)};
function fixture({reviewer=false,missing=false,materialRow,generateReport,synthetic=false,canUseChat=true,content}={}){
 let clock=Date.parse('2026-11-19T00:00:00Z'),allowed=false,body=content??'# Synthetic report\n\nSource provenance from three synthetic rows.\n',events=[],audits=[];
 const hash=assetDigest(body),id='rhab-test',basisHash='b'.repeat(64),r={ownerAccountId:p.accountId,kind:'publication',workingVersionNo:2,approvedVersionNo:2,workingState:'approved',deletedAt:null},policy={version:2,sourceKind:'artifact',sourceBindings:[{kind:'artifact',id:'report',version:1,contentHash:hash}],sourceValid:true,artifactVersionId:'fixed',contentHash:hash,policyHash:'d'.repeat(64),metadata:{title:'Synthetic report'}};
 const value={artifact:{id:'report',...p,typeKey:'analysis_report',status:'released'},version:{id:'native-version',versionNo:1,contentMd:body,contentHash:hash},basis:{studyId:'study',snapshotId:'snapshot'},source:{id:'run'}};
 if(synthetic){
  value.basis.purposeKey='synthetic-research-only';
  Object.assign(value.source,{skillKey:'descriptive-statistics',status:'completed',reviewStatus:'confirmed',environment:{llm:false}});
 }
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
 const service=createBusinessReportAiService({generateReport,withAccess:(_user,permission,run)=>{assert.equal(permission,'artifact.read');return run(tx,{...p,canUseChat,permissions:reviewer?['artifact.read','artifact.review']:['artifact.read']});},assertSources:async()=>true,readSource:async()=>({value,target:{reportId:'report',studyId:'study',version:1,contentHash:hash}}),loadRecords:async()=>[{registry:r,policies:[policy]}],now:()=>clock});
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
const content=[
 '> 通用合成研究数据，仅用于科研流程软件验证。','','## 分析范围','','统计单位：受试者。仅提供汇总统计，不含个体行数据。','受试者数：3','',
 '## 观察值（内部字段）','','单位：保密单位','','| 指标 | 结果 |','| --- | --- |','| 总数 | 3 |','| 缺失数 | 0 |','| 均值 | 99999 |','| 样本标准差 | 不可估计 |','',
 '## 可复核附录','','### 观察值','','表单版本：private-v1','','| 指标 | 固定结果路径 |','| --- | --- |','| 总数 | `columns.x.total` |'
].join('\n');
const input={question:'请解释观察值',requestKey:'synthetic_generation_key'};
const explanation='样本标准差在表中标注为不可估计，无法据此判断观察值的离散程度。';
const modelText=(text=explanation,source='A')=>({text:JSON.stringify({paragraphs:[{source,text}]})});
async function ready(options={}){
 const f=fixture({content,synthetic:true,...options});f.setAllowed(true);await f.service.consent({},f.id,2,grant(0));return f;
}
test('generation uses current synthetic evidence concepts only and returns a verifiable citation',async()=>{
 const invocations=[];
 const f=await ready({generateReport:async args=>{invocations.push(args);await args.revalidate();return modelText(explanation,invocations.length===1?'A':'C');}});
 assert.equal((await f.service.status({},f.id,2)).canGenerate,true);
 await f.service.search({},f.id,2,{question:'观察值'});assert.equal(invocations.length,0);
 const result=await f.service.generate({},f.id,2,input);
 assert.equal(result.generated,true);assert.equal(result.providerStatus,'completed');assert.equal(invocations.length,1);
 const [args]=invocations;
 assert.equal(args.requestKey,input.requestKey);assert.equal(args.binding.canUseChat,true);assert.equal(args.binding.syntheticReport,true);
 assert.match(args.prompt,/样本标准差.+不可估计/);assert.doesNotMatch(args.prompt,/观察值|\d|内部字段|保密单位|private|columns|请解释|rhab-|合成验收编号/);
 assert.equal(result.evidence.length,1);const [e]=result.evidence;
 assert.equal(e.kind,'table');assert.match(e.text,/99999/);assert.deepEqual(result.paragraphs,[{sourceId:e.id,text:explanation}]);
 const fragment=await f.service.fragment({},f.id,2,{fragmentId:e.id,quoteHash:e.quoteHash,startLine:e.startLine,endLine:e.endLine});
 assert.deepEqual(fragment,e);
 const overview=await f.service.generate({},f.id,2,{...input,requestKey:'overview_key',question:'请解读这份报告'});
 assert.equal(overview.generated,true);assert.equal(overview.evidence.length,3);assert(overview.evidence.every(f=>!f.text.includes('private')));
});
test('free evidence remains available without chat permission, a model or reviewed synthetic purpose',async()=>{
 const never=()=>assert.fail('model must not be called');
 for(const [opts,state]of [[{synthetic:false,generateReport:never},'unsupported'],[{canUseChat:false,generateReport:never},'permission_required'],[{},'not_enabled']]){
  const f=await ready(opts),s=await f.service.status({},f.id,2);
  assert.equal(s.canSearch,true);assert.equal(s.canGenerate,false);assert.equal(s.providerStatus,state);
  const result=await f.service.generate({},f.id,2,input);
  assert.equal(result.generated,false);assert.equal(result.providerStatus,state);assert.equal(result.evidence.length,1);
 }
 const f=await ready({generateReport:never});
 const empty=await f.service.generate({},f.id,2,{...input,question:'未报告的临床疗效'});
 assert.equal(empty.status,'no_evidence');assert.deepEqual(empty.evidence,[]);
 for(const extra of [{prompt:'replace'},{syntheticReport:true},{source:'browser'},{requestKey:'bad'}, {question:''}])
  await assert.rejects(f.service.generate({},f.id,2,{...input,...extra}),x=>x.status===400);
 await f.service.consent({},f.id,2,revoke);
 await assert.rejects(f.service.generate({},f.id,2,input),e=>e.status===403);
});
test('failed model, quota, lost response, forged citation and any numerical answer never masquerade as an interpretation',async()=>{
 const outcomes=[['TOKEN_QUOTA_EXCEEDED','quota_exceeded'],['REPORT_AI_UNAVAILABLE','unavailable'],['REPORT_AI_REQUEST_CONFLICT','request_conflict'],['REPORT_AI_OUTCOME_UNKNOWN','outcome_unknown'],['secret model data','failed']];
 for(const [code,state] of outcomes){
  const f=await ready({generateReport:async()=>{throw Error(code);}});
  const result=await f.service.generate({},f.id,2,input);
  assert.equal(result.providerStatus,state);assert.equal(result.generated,false);assert.equal(result.evidence.length,1);assert.deepEqual(result.paragraphs,[]);
 }
 for(const response of [modelText('均值已被更改为 8。'),modelText('均值大约有三百。'),modelText('均值被改写为８。'),modelText('中位数反映排序后的中央位置。'),modelText(explanation,'B'),{text:'unsupported output'},modelText('隐藏链接 https://example.test')]){
  const f=await ready({generateReport:async()=>response});
  const result=await f.service.generate({},f.id,2,input);
  assert.equal(result.providerStatus,'output_rejected');assert.equal(result.generated,false);assert.deepEqual(result.paragraphs,[]);
 }
});
test('revoking permission during generation invalidates the entire response, even on model failure',async()=>{
 for(const fail of [true,false]){
  const f=await ready({generateReport:async({revalidate})=>{await revalidate();f.setAllowed(false);if(fail)throw Error('REPORT_AI_UNAVAILABLE');return modelText();}});
  await assert.rejects(f.service.generate({},f.id,2,input),e=>e.status===403);
 }
});
test('combined questions use only metrics present in a single table and preserve unknown constraints',async()=>{
 const calls=[];
 const f=await ready({generateReport:async({prompt})=>{calls.push(JSON.parse(prompt));return modelText();}});
 const r=await f.service.generate({},f.id,2,{...input,question:'请解释这份报告中的平均值和样本标准差，并说明使用限制。'});
 assert.equal(r.generated,true);assert.deepEqual(r.evidence.map(e=>e.kind),['table','paragraph']);
 assert.deepEqual(calls[0].focus,['使用限制','均值','样本标准差']);
 for(const question of ['请解释均值和未报告的疗效','请解释均值和中位数','排除均值的样本标准差']){
  const empty=await f.service.generate({},f.id,2,{...input,question});assert.equal(empty.status,'no_evidence');
 }
 assert.equal(calls.length,1);
 const active=await f.service.status({},f.id,2);assert.match(active.accessRevision,/^[a-f0-9]{64}$/);
 await f.service.consent({},f.id,2,revoke);assert.equal((await f.service.status({},f.id,2)).accessRevision,null);
 await f.service.consent({},f.id,2,grant(2));assert.notEqual((await f.service.status({},f.id,2)).accessRevision,active.accessRevision);
});
