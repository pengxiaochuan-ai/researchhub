import {randomUUID} from 'node:crypto';
import {rawMetrics,rawVersions} from '../../src/raw-technical-analysis.js';
import {pairColumns,pairedLabel,pairedVersions} from '../../src/paired-analysis.js';
import {basis,run,presentation} from '../research-analysis/t17-presentation-fixture.mjs';
import {buildT17Report,rawReportVariable} from '../research-analysis/t17-report-content.mjs';
import test from'node:test';import assert from'node:assert/strict';
import{assetDigest}from'../../scripts/research-assets-registration-contract.mjs';
import{deriveMaterialBasis}from'./material-ai-basis.mjs';
import {createReportJobs} from './report-ai-jobs.mjs';
import{createBusinessReportAiService}from'./report-ai-business.mjs';
const p={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project',accountId:'actor',authVersion:0,identityRevision:'a'.repeat(64)};
function fixture({reviewer=false,missing=false,materialRow,generateReport,synthetic=false,canUseChat=true,content,native}={}){
 let clock=Date.parse('2026-11-19T00:00:00Z'),allowed=false,body=content??'# Synthetic report\n\nSource provenance from three synthetic rows.\n',events=[],audits=[];
 const hash=assetDigest(body),id='rhab-test',basisHash='b'.repeat(64),r={ownerAccountId:p.accountId,kind:'publication',workingVersionNo:2,approvedVersionNo:2,workingState:'approved',deletedAt:null},policy={version:2,sourceKind:'artifact',sourceBindings:[{kind:'artifact',id:'report',version:1,contentHash:hash}],sourceValid:true,artifactVersionId:'fixed',contentHash:hash,policyHash:'d'.repeat(64),metadata:{title:'Synthetic report'}};
 const value={artifact:{id:'report',...p,typeKey:'analysis_report',status:'released'},version:{id:'native-version',versionNo:1,contentMd:body,contentHash:hash},basis:{studyId:'study',snapshotId:'snapshot'},source:{id:'run'}};
 if(synthetic){
  value.basis.purposeKey='synthetic-research-only';
  Object.assign(value.source,{skillKey:'descriptive-statistics',status:'completed',reviewStatus:'confirmed',environment:{llm:false}});
 }
 if(native){
  Object.assign(value.version,{contentBlocks:native.contentBlocks});
  value.source=native.source;value.basis=native.basis;
 }
 const {basisKey}=deriveMaterialBasis(p,{studyId:'study',reportId:'report',version:1},value);
 const reservations=[];
 const tx={tokenQuotaReservation:{findFirst:async({where,select})=>{
  assert.deepEqual(Object.keys(where).sort(),['accountId','id','requestKey','tenantId']);
  assert.deepEqual(select,{status:true,reservedTokens:true});
  return reservations.find(r=>Object.entries(where).every(([k,v])=>r[k]===v))??null;
 }},auditLog:{findMany:async({where})=>{
  assert.equal(where.tenantId,p.tenantId);assert.equal(where.accountId,p.accountId);
  assert.equal(where.target,id);assert.equal(where.researchProjectId,p.researchProjectId);
  assert.equal(where.studyGroupId,p.studyGroupId);assert.deepEqual(where.meta.path,['requestProof']);
  return audits.filter(e=>where.action.in.includes(e.action)&&e.meta.requestProof===where.meta.equals);
 },create:async({data})=>{audits.push(data);return{id:'audit-'+audits.length};}},researchArtifactVersion:{findFirst:async()=>({contentMd:body,contentHash:hash})},$queryRawUnsafe:async(sql,...args)=>{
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
 return{service,id,r,policy,events,audits,value,reservations,setAllowed:v=>allowed=v,setBody:v=>body=v,advance:ms=>clock+=ms};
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

// Use the real T17 renderer so the section order, appendix and line offsets
// exercise the same contract as released fixed-version reports.
function formal({metric,fields=1,secondLabel='心率'}={}){
 const source=run(),fixed={...basis,purposeKey:'synthetic-research-only',...(metric?rawVersions:pairedVersions)};
 source.dataSources.analysisBasis=fixed;
 const variables=metric?[rawReportVariable(metric.variable.key)]:
  pairColumns(presentation.variables.slice(0,fields)).map(v=>({...v,label:pairedLabel('RECHECK',v,v.key.startsWith('v1')?'观察值':secondLabel)}));
 const layout={schemaVersion:presentation.schemaVersion,variables,...(metric?{sourceKind:'raw_technical',subjectCount:1,samples:123456}: {})};
 const {outputs}=source.artifactRefs,column=outputs.columns.v1;
 const rowCount=metric?1:3;
 outputs.rowCount=rowCount;
 outputs.columns=Object.fromEntries(variables.map(({key},i)=>{
  const dev=i%3+1;
  return [key,{...column,total:rowCount,observed:rowCount,min:metric?0.5:-dev,max:metric?0.5:dev,mean:metric?0.5:0,
   median:metric?0.5:0,sampleStdDev:metric?null:dev,status:metric?'single_observation':'available'}];
 }));
 const evidence=(name,value)=>({name,value,assumptions:['manifestHash:'+fixed.manifestHash]});
 source.numericEvidence=[evidence('rowCount',rowCount)];
 for(const [key,stats] of Object.entries(outputs.columns))for(const [stat,n] of Object.entries(stats)){
  if(typeof n==='number')source.numericEvidence.push(evidence('columns.'+key+'.'+stat,n));
 }
 const built=buildT17Report(source,fixed,'报告标题不决定表型',layout);
 return {content:built.contentMd,native:{basis:fixed,contentBlocks:built.contentBlocks,source}};
}
test('paired table identity, change direction and fixed lines survive generation, search and fragment reread',async()=>{
 const calls=[],fixture=formal();
 const f=await ready({...fixture,generateReport:async({prompt,revalidate})=>{
  await revalidate();calls.push(prompt);return modelText('样本标准差描述观测值的离散程度。');
 }});
 const status=await f.service.status({},f.id,2);
 assert.equal(status.reportKind,'paired');assert.equal(status.validForMs,86400000);
 assert.equal(status.material.expiresAt,undefined);
 for(const [question,direction,dev] of [['请解释基线的样本标准差','基线',1],['请解释复查的样本标准差','复查',2],
  ['请解释配对变化的样本标准差','复查减基线',3],['请解释复查减去基线的样本标准差','复查减基线',3],
  ['请解释观察值 · 配对变化（RECHECK 复查减基线）的样本标准差','复查减基线',3]]){
  const answer=await f.service.generate({},f.id,2,{...input,question});
  assert.equal(answer.generated,true,question);assert.equal(answer.evidence.length,1);
  const [part]=answer.evidence;
  assert(part.text.includes('| 样本标准差 | '+dev+' |'));
  assert(answer.scope.includes(direction));assert(part.headingPath[0].includes(direction));
  assert.equal(fixture.content.split('\n').slice(part.startLine-1,part.endLine).join('\n'),part.text);
  assert.equal(answer.paragraphs[0].sourceId,part.id);
  assert.deepEqual(await f.service.fragment({},f.id,2,{fragmentId:part.id,quoteHash:part.quoteHash,startLine:part.startLine,endLine:part.endLine}),part);
  assert.deepEqual((await f.service.search({},f.id,2,{question})).evidence,[part]);
  assert(calls.at(-1).includes(dev===3?'配对差值':direction));assert.doesNotMatch(calls.at(-1),/观察值|RECHECK|复查减基线|\d|请解释|columns|rhab-|_baseline/);
 }
 assert.equal(calls.length,5);
});
test('reversed, ambiguous and out-of-scope questions do not select another table or incur a paid call',async()=>{
 const f=await ready({...formal({fields:2}),generateReport:async()=>assert.fail('no generation')});
 for(const question of ['样本标准差','请解释配对变化的样本标准差','请解释观察值基线减复查的均值','心率复查和基线的均值',
  '请解释心率配对变化的疗效','排除心率复查的样本标准差','请解释心率配对变化的均值和发病率']){
  const r=await f.service.generate({},f.id,2,{...input,question});
  assert.equal(r.providerStatus,'no_evidence',question);assert.deepEqual(r.evidence,[]);
 }
 const s=await f.service.search({},f.id,2,{question:'请解释心率配对变化的均值'});
 assert.equal(s.evidence.length,1);assert.match(s.evidence[0].headingPath[0],/心率 · 配对变化/);
 const all=await f.service.search({},f.id,2,{question:'样本标准差'});
 assert.equal(all.evidence.length,6);assert(all.evidence.every(p=>!p.text.includes('columns.')));
});
test('technical reports are limited to subject-level acquisition summaries for every approved measure',async()=>{
 for(const metric of rawMetrics){
  const f=await ready({...formal({metric}),generateReport:async({prompt})=>{
   assert.match(prompt,/技术采集指标/);assert.match(prompt,/样本标准差.+不可估计/);
   assert.doesNotMatch(prompt,/\d|RECHECK|rhab-|columns|raw_|请解释/);return modelText();
  }});
  assert.equal((await f.service.status({},f.id,2)).reportKind,'technical');
  const r=await f.service.generate({},f.id,2,{...input,question:'请解释'+metric.label+'的样本标准差'});
  assert.equal(r.generated,true,metric.label);assert.match(r.scope,/不能据此判断个体健康状态/);
  assert.equal(r.evidence.length,1);assert.equal(r.evidence[0].headingPath[0],metric.label);
  const unknown=await f.service.generate({},f.id,2,{...input,question:'请解释复查的临床变化'});
  assert.equal(unknown.providerStatus,'no_evidence');
 }
});
test('reject clinical claims and wrong table roles even without numbers, allow explicit limitations',async()=>{
 let text;
 const generateReport=async()=>modelText(text);
 const paired=await ready({...formal(),generateReport}),raw=await ready({...formal({metric:rawMetrics[2]}),generateReport});
 for(const [f,question,claim] of [[paired,'基线的均值','复查均值反映集中趋势。'],[paired,'配对变化的均值','变化来自基线减复查。'],
  [paired,'配对变化的均值','结果证明治疗有效。'],[raw,'样本标准差','该指标显示个体健康状态正常。'],
  [raw,'均值','采样点代表受试者人数。'],[raw,'样本标准差','未估计表示没有变化。']]){
  text=claim;
  const r=await f.service.generate({},f.id,2,{...input,requestKey:randomUUID(),question});
  assert.equal(r.providerStatus,'output_rejected',claim);assert.deepEqual(r.paragraphs,[]);
 }
 text='样本标准差不可估计，不能据此判断疗效。';
 assert.equal((await raw.service.generate({},raw.id,2,{...input,requestKey:randomUUID(),question:'样本标准差'})).generated,true);
});
test('incomplete or incompatible typed metadata leaves free original lookup available without generation',async()=>{
 for(const corrupt of [v=>delete v.contentBlocks[0].presentation,v=>v.basis.variableMapVersion=rawVersions.variableMapVersion,
   v=>v.contentBlocks[0].presentation.variables.reverse()]){
  const report=formal();corrupt(report.native);
  const f=await ready({...report,generateReport:async()=>assert.fail('unexpected generation')});
  const status=await f.service.status({},f.id,2);
  assert.equal(status.canGenerate,false);assert.equal(status.canSearch,true);
  assert.equal((await f.service.generate({},f.id,2,{...input,requestKey:randomUUID(),question:'样本标准差'})).providerStatus,'unsupported');
 }
});
test('revoking personal permission while a paired interpretation runs discards the entire response',async()=>{
 const f=await ready({...formal(),generateReport:async()=>{await f.service.consent({},f.id,2,revoke);return modelText();}});
 await assert.rejects(f.service.generate({},f.id,2,{...input,requestKey:randomUUID(),question:'配对变化的均值'}),e=>e.status===403);
 const status=await f.service.status({},f.id,2);
 assert.equal(status.canSearch,false);assert.equal(status.validForMs,0);assert.equal(status.reportKind,undefined);
});
test('paired questions support natural wording and a citation request without dropping other constraints',async()=>{
 let calls=0;
 const f=await ready({...formal(),generateReport:async({prompt})=>{
  calls++;
  const sent=JSON.parse(prompt);
  assert.deepEqual(sent.focus,['样本标准差']);
  assert.deepEqual(sent.sources[0].facts,[['样本标准差','有汇总结果']]);
  assert.equal(sent.sources[0].scope,'受试者配对差值');
  assert.doesNotMatch(prompt,/均值|中位数|复查减基线|原文|观察值|RECHECK|\d/u);
  return modelText('样本标准差描述同一受试者配对观测所得差值在受试者间的离散程度。');
 }});
 const cases=[
  '请解释配对变化的样本标准差，并引用原文。','请解释配对变化的标准差','请解释配对变化样本标准差的意义',
  '这里的配对变化的标准差如何理解？','请问，配对差值的标准差代表什么？',
  '请帮我解释一下本报告中同一受试者复查减去基线的样本标准差，附上原文。',
  '如何理解复查−基线的标准差？','配对变化的标准差是什么意思？请引用原文。'
 ];
 for(const question of cases){
  const search=await f.service.search({},f.id,2,{question});
  assert.equal(search.status,'ready',question);
  assert.equal(search.evidence.length,1);
  assert.match(search.evidence[0].headingPath[0],/复查减基线/);
  const r=await f.service.generate({},f.id,2,{...input,requestKey:randomUUID(),question});
  assert.equal(r.providerStatus,'completed',question);
  assert.deepEqual(r.evidence,search.evidence);
  assert.match(r.scope,/复查减基线/);
 }
 for(const question of ['基线减复查的标准差','基线与复查标准差','排除配对变化的标准差','请解释配对变化的总体标准差',
  '请解释配对变化的标准差是否代表疗效','请解释配对变化的标准差，并引用其他报告原文。','配对变化的标准差及置信区间']){
  assert.equal((await f.service.generate({},f.id,2,{...input,requestKey:randomUUID(),question})).providerStatus,'no_evidence',question);
 }
 assert.equal(calls,cases.length);
});
test('paired output must explain every focused statistic at its table and cannot state magnitude or reverse the difference',async()=>{
 let prose;
 const f=await ready({...formal(),generateReport:async()=>modelText(prose)});
 const generate=question=>f.service.generate({},f.id,2,{...input,requestKey:randomUUID(),question});
 const target='请解释配对变化的样本标准差';
 for(const claim of [
  '本表均值反映总体平均水平。','请在原文中核对，不能推断疗效。','样本标准差表示样本间的差异巨大。',
  '样本标准差说明受试者之间差异很小。','样本标准差表明治疗效果较强。','样本标准差显示波动较大。',
  '样本标准差描述从基线中扣去复查值的离散程度。','样本标准差反映基线值减去复查值的离散程度。',
  '样本标准差反映基线和复查相减后的离散程度。','样本标准差基于复查加上基线所得结果。',
  '样本标准差是同一位受试者的差值，结果约为一。','样本标准差大约有两个单位。'
 ]){
  prose=claim;
  const r=await generate(target);
  assert.equal(r.providerStatus,'output_rejected',claim);assert.deepEqual(r.paragraphs,[]);
 }
 for(const claim of ['样本标准差描述同一受试者复查减基线后差值的离散程度。','样本标准差反映同一名受试者的配对差值在样本中的离散程度。',
 '样本标准差说明差值围绕均值的离散程度，不能据此判断疗效。']){
  prose=claim;
  assert.equal((await generate(target)).providerStatus,'completed',claim);
 }
 prose='样本标准差描述配对差值的离散程度。';
 assert.equal((await generate('配对变化的均值和样本标准差')).providerStatus,'output_rejected');
 prose='均值表示配对差值的平均水平，样本标准差描述差值的离散程度。';
 assert.equal((await generate('配对变化的均值和样本标准差')).providerStatus,'completed');
});
test('paired multi-source answers cannot hide a reversed direction or a missing metric in a limitations citation',async()=>{
 let paragraphs;
 const f=await ready({...formal(),generateReport:async()=>({text:JSON.stringify({paragraphs})})});
 const question='请解释配对变化的均值和标准差，并说明使用限制，引用原文。';
 const mean={source:'A',text:'均值描述受试者配对差值的平均水平。'};
 const spread={source:'A',text:'样本标准差反映差值围绕均值的离散程度，计量单位与差值相同。'};
 const limit={source:'B',text:'材料仅用于合成科研流程核对。'};
 for(const invalid of [
  [spread,limit],[mean,{...spread,source:'B'}],
  [mean,spread,{source:'B',text:'配对变化是用基线扣除复查结果。'}],
  [mean,spread,{source:'B',text:'本次研究表明效果较强。'}]
 ]){
  paragraphs=invalid;
  const r=await f.service.generate({},f.id,2,{...input,requestKey:randomUUID(),question});
  assert.equal(r.providerStatus,'output_rejected');assert.deepEqual(r.paragraphs,[]);
 }
 paragraphs=[mean,spread,limit];
 const r=await f.service.generate({},f.id,2,{...input,requestKey:randomUUID(),question});
 assert.equal(r.providerStatus,'completed');assert.equal(r.evidence.length,2);
 assert.deepEqual(r.paragraphs.map(p=>p.sourceId),[r.evidence[0].id,r.evidence[0].id,r.evidence[1].id]);
});

test('charge is receipt-only, scoped to current account, report, consent and request',async()=>{
 const f=fixture({synthetic:true}),requestKey='synthetic-request';
 f.setAllowed(true);await f.service.consent({},f.id,2,grant(0));
 const charge=(k=requestKey)=>f.service.charge({},f.id,2,{requestKey:k});
 await assert.rejects(f.service.charge({},f.id,2,{requestKey,question:'free text'}),e=>e.status===400);
 const {reportRequestProof}=await import('./report-ai-receipt.mjs');
 const {binding}=await f.service.reader.search({},{assetId:f.id,version:2,question:'Source provenance'});
 const requestProof=reportRequestProof(binding,requestKey);
 assert.deepEqual(await charge(),{state:'unknown'});
 const {createHash}=await import('node:crypto');
 const key='report-qa:'+createHash('sha256').update(JSON.stringify([p.tenantId,p.accountId,requestKey])).digest('hex');
 const row={tenantId:p.tenantId,accountId:p.accountId,requestKey:key,id:'res',status:'active',reservedTokens:8480n};
 const start={action:'hub.report.interpretation.started',meta:{requestProof,reservationId:row.id}};
 f.audits.push(start);
 assert.deepEqual(await charge(),{state:'unknown'});
 f.reservations.push(row);
 assert.deepEqual(await charge(),{state:'started'});
 row.status='reconciliation_required';
 assert.deepEqual(await charge(),{state:'reconciliation_required',reservedTokens:'8480'});
 for(const k of ['requestKey','tenantId','accountId','id']){
  const original=row[k];row[k]='changed';assert.deepEqual(await charge(),{state:'unknown'});row[k]=original;
 }
 assert.deepEqual(await charge('another-key'),{state:'unknown'});
 f.audits.push(start);assert.deepEqual(await charge(),{state:'unknown'});f.audits.pop();
 row.status='released';assert.deepEqual(await charge(),{state:'unknown'});
 row.status='reconciliation_required';
 f.audits.push({action:'hub.report.interpretation.settled',meta:{requestProof,totalTokens:100,inputHash:'hidden'}});
 assert.deepEqual(await charge(),{state:'settled',totalTokens:100});
 assert.deepEqual(await charge('another-key'),{state:'unknown'});
 await f.service.consent({},f.id,2,revoke);
 await assert.rejects(charge(),e=>e.status===403);
 await f.service.consent({},f.id,2,grant(2));assert.deepEqual(await charge(),{state:'unknown'});
 f.setAllowed(false);await assert.rejects(charge(),e=>e.status===403);
});

const resultMiss=e=>{
 assert.equal(e.status,404);
 assert.equal(e.code,'ASSET_CATALOG_REPORT_RESULT_UNAVAILABLE');
 assert.equal(e.message,'上次解读已过期或不可用，请核对上次生成用量。');
 assert.deepEqual(Object.keys(e).sort(),['code','status']);
 return true;
};

test('absent results cannot reveal report existence, consult the source or dispatch; actual capacity is still a service fault',async()=>{
 let reads=0,calls=0;
 const args=[p,'rhab-do-not-disclose',2,input];
 const jobs=createReportJobs({search:async()=>{reads++;throw Error('no read');}},()=>{calls++;},{capacity:0});
 await assert.rejects(jobs.result(...args),resultMiss);
 await assert.rejects(jobs.result(p,'other',2,{...input,requestKey:randomUUID()}),resultMiss);
 await assert.rejects(jobs.result(p,'other',2,{...input,requestKey:''}),e=>e.status===400);
 await assert.rejects(jobs.generate(...args),e=>e.status===503);
 assert.equal(reads,0);assert.equal(calls,0);
});

test('one charged call across long polls and gateway duplicates, fresh permission and body required for retrieval',async()=>{
 let finish,started=0;
 const f=await ready({generateReport:async()=>{
  started++;
  return new Promise(resolve=>{finish=()=>resolve(modelText());});
 }});
 const {service:s,id}=f;
 const first=s.generate(p,id,2,input);
 while(!finish)await new Promise(resolve=>setImmediate(resolve));
 const duplicate=s.generate(p,id,2,{...input});
 for(const k of ['tenantId','accountId','studyGroupId','researchProjectId','authVersion'])
  await assert.rejects(s.result({...p,[k]:'other'},id,2,input),resultMiss);
 await assert.rejects(s.result(p,id,2,{...input,question:'解读均值'}),resultMiss);
 await assert.rejects(s.result(p,id,1,input),resultMiss);
 finish();
 const response=await first;
 assert(response.generated);assert.deepEqual(await duplicate,response);
 assert.deepEqual(await s.result(p,id,2,input),response);
 await s.consent({},id,2,revoke);
 await assert.rejects(s.result(p,id,2,input),e=>e.status===403);
 assert.equal(started,1);
});

test('slow reads stay bounded, no content in pending, no regeneration for changed or missing result',async()=>{
 let release,calls=0;
 const pack={binding:{canUseChat:false},plan:{},status:'ready',packHash:'original',evidence:['private']};
 const gate=new Promise(resolve=>{release=resolve;});
 const jobs=createReportJobs({search:async()=>{calls++;await gate;return pack;}},()=>assert.fail(),{waitMs:4,retainMs:80});
 const args=[p,'rhab-test',2,input];
 const wait={schema:'rh-report-qa-wait.v1',state:'pending'};
 assert.deepEqual(await jobs.generate(...args),wait);
 assert.deepEqual(await jobs.result(...args),wait);
 assert.equal(calls,1);
 release();assert.equal((await jobs.result(...args)).providerStatus,'permission_required');
 pack.packHash='changed';
 await assert.rejects(jobs.result(...args),e=>e.status===409);
 await new Promise(resolve=>setTimeout(resolve,95));
 await assert.rejects(jobs.result(...args),resultMiss);
 assert.equal(calls,3);
});

test('paired report returns balance refusal with evidence only, never generated prose',async()=>{
 const f=await ready({...formal(),generateReport:async()=>{throw Object.assign(Error('private provider body'),{code:'REPORT_AI_PROVIDER_BALANCE'});}});
 const r=await f.service.generate({},f.id,2,{...input,requestKey:randomUUID(),question:'请解释配对变化的样本标准差，并引用原文。'});
 assert.equal(r.providerStatus,'provider_balance');assert.equal(r.generated,false);assert.deepEqual(r.paragraphs,[]);
 assert.equal(r.evidence.length,1);assert(!JSON.stringify(r).includes('private provider body'));
});

test('nested variable names in paired reports require exactly one complete name and role',async()=>{
 let calls=0;
 for(const secondLabel of ['可选观察值','观察值']){
  const f=await ready({...formal({fields:2,secondLabel}),generateReport:async()=>{calls++;return modelText('样本标准差描述观测值的离散程度。');}});
  for(const term of ['可选观察值','观察值','观察值和可选观察值','','其他可选观察值','未完成的观察值']){
   const question='请解释'+term+'配对变化的样本标准差';
   const expected=secondLabel==='可选观察值'&&['观察值','可选观察值'].includes(term);
   const search=await f.service.search({},f.id,2,{question});
   const answer=await f.service.generate({},f.id,2,{requestKey:randomUUID(),question});
   for(const result of [search,answer]){
    assert.equal(result.status,expected?'ready':'no_evidence',question);
    assert.equal(result.evidence.length,expected?1:0);
    if(expected)assert(result.evidence[0].headingPath[0].startsWith(term+' · 配对变化'));
   }
   assert.equal(answer.generated,expected);
  }
 }
 assert.equal(calls,2);
});
