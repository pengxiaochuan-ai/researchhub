import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAuditQuery,projectAudit,projectProof} from './contract.mjs';
test('audit filters are bounded and unknown parameters rejected',()=>{
 assert.deepEqual(parseAuditQuery({}),{take:20,skip:0});
 for(const q of [{tenantId:'other'},{take:'0'},{skip:'-1'},{take:'1e2'},{action:'<script>'},{target:'a?secret=x'}])assert.throws(()=>parseAuditQuery(q),{status:400});
 assert.equal(parseAuditQuery({action:'researchhub.protocol.approve',target:'p-1',skip:'20'}).skip,20);
});
const row={id:'log-1',tenantId:'t',accountId:'a',action:'researchhub.protocol.approve',target:'p-1',createdAt:new Date('2026-11-13T00:00:00Z'),meta:{password:'SECRET',reason:'PATIENT',token:'SECRET'}};
test('list never projects meta or assumes success from action',()=>{
 const v=projectAudit(row,'管理员');assert.equal(v.result,'未记录结果');assert.equal(v.actionLabel,'批准研究方案');assert(!JSON.stringify(v).includes('SECRET'));assert(!JSON.stringify(v).includes('PATIENT'));
});
test('unknown actions and invalid target retain minimal metadata without invented evidence',()=>{
 const v=projectAudit({...row,action:'unknown_action',target:'secret@example.org'},null);assert.equal(v.objectId,null);assert.equal(v.actionLabel,'其他操作');assert.equal(v.actorLabel,'操作者未记录');
});
test('unsupported action, missing metadata and failed verification are distinct',()=>{
 assert.equal(projectProof({...row,action:'unknown'},null).status,'unrecognized');assert.equal(projectProof({...row,meta:{}},null).status,'missing');assert.equal(projectProof(row,null).status,'unavailable');
});
test('prototype property names remain unrecognized plain action labels',()=>{
 for(const action of ['constructor','__proto__','toString']){assert.equal(projectAudit({...row,action},null).actionLabel,'其他操作');assert.equal(projectProof({...row,action},null).status,'unrecognized');}
});
test('receipt proof must match audit, actor, action and target; private protocol body is excluded',()=>{
 const p={audit_id:row.id,actor_id:row.accountId,action:'protocol.approve',target_id:row.target,result:{protocol:{id:row.target,versionNumber:2,status:'approved',methodsSummary:'SECRET'},policy:{sections:'SECRET'}}};
 const v=projectProof(row,{kind:'operation',row:p});assert.equal(v.status,'verified');assert.deepEqual(v.fields,[{label:'方案版本',value:'2'},{label:'该次提交后的状态',value:'已批准'}]);assert(!JSON.stringify(v).includes('SECRET'));
 for(const key of ['audit_id','actor_id','action','target_id'])assert.equal(projectProof(row,{kind:'operation',row:{...p,[key]:'bad'}}).status,'unavailable');
});
test('directory proof exposes decision/version only and unknown evidence is explicit',()=>{
 const v=projectProof({...row,action:'directory_decision_approve'},{kind:'decision',row:{decision:'approve',decision_version:2,audience:'tenant'}});assert.equal(v.status,'verified');assert(!JSON.stringify(v).includes('reason'));assert.equal(projectProof(row,null).status,'unavailable');
});
test('token proof projects reconciled usage, never prompt, credentials or remaining balance',()=>{
 const v=projectProof({...row,action:'hub.token.reconciled'},{kind:'billing',row:{actualTokens:125,prompt:'SECRET',balance:999}});assert.equal(v.status,'verified');assert.deepEqual(v.fields,[{label:'该次已结算Token',value:'125'}]);assert(!JSON.stringify(v).includes('SECRET'));assert(!JSON.stringify(v).includes('999'));
});

test('retrieval receipt discloses bounded counts only and never implies a model charge',()=>{
 const log={action:'hub.review.retrieval'};
 const entry={kind:'review',row:{status:'partial',records:4,abstracts:2,query:'PRIVATE_DATA'}};
 const result=projectProof(log,entry);
 assert.equal(result.status,'receipt');assert.equal(result.fields[2].value,'2');
 assert(!JSON.stringify(result).includes('PRIVATE_DATA'));
 assert.equal(projectProof(log,{...entry,row:{...entry.row,abstracts:5}}).status,'unavailable');
 assert.equal(projectProof(log,null).status,'missing');
});

test('the six incident action types have specific results and do not expose personal data',()=>{
 const cases=[
  ['login',null,'登录系统','身份验证通过'],
  ['create_subject',null,'新建受试者档案','已建立档案'],
  ['researchhub.subject.create',{studyId:'INTERNAL'},'确认研究建档','已保存建档回执'],
  ['knowledge_session_create',null,'新建岐研 AI 对话','已新建对话'],
  ['hub.acceptance.g03.disabled_fixture',{synthetic:true,disabled:true},'创建停用的合成账号','创建时已停用'],
 ];
 for(const [action,meta,label,result] of cases){
  const log={...row,action,meta,target:'account@example.org'};
  const evidence=projectProof(log,null);
  assert.equal(evidence.status,'recorded');
  const detail=projectAudit(log,'管理员',evidence);
  assert.equal(detail.actionLabel,label);assert.equal(detail.result,result);
  assert.doesNotMatch(JSON.stringify({detail,evidence}),/INTERNAL|@/);
  if(action==='login')assert.deepEqual(evidence.changes,[]);
 }
});
test('account status is matched to the receipt, old values are not inferred from current state',()=>{
 const meta={schemaVersion:'researchhub.account-status.receipt.v1',targetAccountId:'member',operation:'delete_account',
  result:{id:'member',status:'disabled'},restoreRevocationId:'PRIVATE'};
 const log={...row,action:'update_account',meta},proof={kind:'account',row:{id:'member',status:'deleted'}};
 const receipt=projectProof(log,proof),list=projectAudit(log,'管理员');
 assert.equal(list.actionLabel,'删除账号');assert.equal(list.result,'已删除');
 assert.deepEqual(receipt.changes,[{label:'账号状态',before:null,after:'已删除'}]);
 assert.doesNotMatch(JSON.stringify(receipt),/PRIVATE/);
 const recorded={...log,meta:{...meta,changes:[{key:'status',before:'disabled',after:'deleted'}]}};
 assert.deepEqual(projectProof(recorded,proof).changes,[{label:'账号状态',before:'停用',after:'已删除'}]);
 assert.equal(projectProof(recorded,{kind:'account',row:{id:'other',status:'deleted'}}).status,'unavailable');
 assert.equal(projectAudit(recorded,null,projectProof(recorded,null)).result,'结果待核对');
 assert.equal(projectAudit({...log,meta:{}},null).result,'未记录结果');
 assert.equal(projectAudit({...log,meta:{status:'disabled'}},null).actionLabel,'停用账号');
});
test('historical nested role and quota snapshots expose only allowed changes',()=>{
 const member={...row,action:'pi_project_member_change',meta:{before:{roleKey:'researcher',status:'active'},
  after:{roleKey:'data_manager',status:'disabled'},reason:'PRIVATE'}};
 assert.deepEqual(projectProof(member,null).changes,[
  {label:'成员状态',before:'在组',after:'已停用'},{label:'研究角色',before:'科研人员',after:'数据管理员'}]);
 const quota={...row,action:'hub.token.account_quota_changed',meta:{requestKey:'PRIVATE',input:{action:'daily',requestKey:'PRIVATE'},
  before:{dailyLimit:null},after:{dailyLimit:'0',reserved:'1234567'}}};
 assert.deepEqual(projectProof(quota,null).changes,[{label:'每日上限（Token）',before:'未设置',after:'0'}]);
 assert.doesNotMatch(JSON.stringify(projectProof(quota,null)),/PRIVATE|1234567/);
 const missing={...quota,meta:{...quota.meta,before:{}}};
 assert.equal(projectProof(missing,null).changes[0].before,null);
});
test('snapshots do not copy arbitrary fields, model input or invalid enum values',()=>{
 const audit=changes=>projectProof({...row,action:'hub.academic.publish',meta:{changes}},null);
 const status={key:'status',before:'draft',after:'published'};
 assert.deepEqual(audit([status,{key:'name',before:'PRIVATE',after:'SECRET'}]).changes,
  [{label:'发布状态',before:'草稿',after:'已发布'}]);
 assert.equal(audit([{...status,before:'toString'}]).changes[0].before,null);
 assert.deepEqual(audit([status,status]).changes,[]);
 assert.doesNotMatch(JSON.stringify(audit([{...status,after:'PRIVATE'}])),/PRIVATE/);
 const protocol={...row,meta:{changes:[{key:'status',before:'pending_review',after:'draft'}]}};
 const proof={kind:'operation',row:{audit_id:row.id,actor_id:row.accountId,action:'protocol.approve',target_id:row.target,result:{protocol:{id:row.target,versionNumber:2,status:'approved'}}}};
 assert.equal(projectProof(protocol,proof).status,'unavailable');
});
test('study, enrollment, role and analysis statuses use domain-specific vocabulary',()=>{
 for(const [action,key,before,after,from,to] of [
  ['researchhub.study.create','status','draft','study_created','草稿','已建立研究'],
  ['researchhub.intent.update','version',1,2,'1','2'],
  ['hub.admission.approve','status','pending','approved','待审核','已通过'],
  ['researchhub.hub-role.set','status',null,'active','未分配','已启用'],
  ['researchhub.analysis.report.release','status','approved','released','已批准','已发布'],
  ['researchhub.analysis.plan.review','status','pending_review','approved','待审核','已批准'],
 ]){
  const v=projectProof({...row,action,meta:{changes:[{key,before,after}]}},null);
  assert.equal(v.changes[0].before,from,action);assert.equal(v.changes[0].after,to,action);
 }
 const access=projectProof({...row,action:'researchhub.feature_access',meta:{requestKey:'hidden',receipt:{accountId:row.target,requestKey:'hidden',action:'grant'},changes:[{key:'featureAccess',before:false,after:true}]}},null);
 assert.deepEqual(access.changes,[{label:'多模态补权',before:'无补权',after:'有补权'}]);
 for(const action of ['grantAnalysis','grantStatistics','revokeAnalysis','revokeStatistics']){
  const grant=action.startsWith('grant');
  const stats=projectProof({...row,action:'researchhub.feature_access',meta:{tool:'descriptive-statistics',requestKey:'hidden',
   receipt:{accountId:row.target,requestKey:'hidden',action},changes:[{key:'featureAccess',before:!grant,after:grant}]}},null);
  assert.deepEqual(stats.changes,[{label:'统计工具补权',before:grant?'无补权':'有补权',after:grant?'有补权':'无补权'}]);
 }
 for(const [action,meta,from,to] of [['study_visit_update',{from:'planned',to:'in_progress'},'计划中','进行中'],
  ['researchhub_study_task_transition',{fromStatus:'blocked',toStatus:'completed'},'受阻','已完成']]){
  const v=projectProof({...row,action,meta},null);
  assert.equal(v.changes[0].before,from);assert.equal(v.changes[0].after,to);
 }
});

test('historical decisions require the same tenant, study, operator, audit, target, request and action',()=>{
 for(const name of ['analysis.report.review','analysis.plan.review','full.analysis.plan.review']){
  const report=name==='analysis.report.review',requestKey='request-123';
  const log={...row,action:'researchhub.'+name,studyGroupId:'group',researchProjectId:'project',
   meta:{requestKey,...(report?{studyId:'study',artifactId:row.target}:{planId:row.target})}};
  const r={tenant_id:row.tenantId,actor_id:row.accountId,audit_id:row.id,target_id:row.target,request_key:requestKey,
   study_id:'study',study_group_id:'group',execution_project_id:'project',action:name,receipt_action:name,receipt_target:row.target,
   receipt_key:requestKey,result_target:row.target,decision:report?'changes_requested':'revoked'};
  const proof=raw=>projectProof(log,{kind:'analysisDecision',row:raw});
  const expected=report?'待修改':'已撤销';
  assert.equal(proof(r).status,'verified');
  assert.equal(proof(r).changes[0].before,null);
  assert.equal(proof(r).changes[0].after,expected);
  assert.equal(projectAudit(log,'管理员',proof(r)).result,expected);
  for(const key of Object.keys(r)){
   if(key==='study_id'&&!report)continue; // bound to the group and execution project in the SQL join.
   const invalid=proof({...r,[key]:'mismatch'});
   assert.equal(invalid.status,'unavailable',key);
   assert.equal(projectAudit(log,null,invalid).result,'结果待核对');
  }
  log.meta.changes=[{key:'status',before:report?'in_review':'pending_review',after:'approved'}];
  assert.equal(proof(r).status,'unavailable');
 }
});

test('action dictionary covers represented legacy business workflows and never invents an outcome for unknown codes',async()=>{
 const {actionLabels}=await import('./contract.mjs');
 for(const [action,label] of Object.entries(actionLabels)){
  assert.match(label,/[\u4e00-\u9fff]/);
  assert.equal(parseAuditQuery({action}).action,action);
  for(const meta of [null,{},[],{changes:[{key:'status',before:'PRIVATE',after:'PRIVATE'}]}]){
   const record={...row,meta,action};
   assert.doesNotMatch(JSON.stringify([projectAudit(record,null),projectProof(record,null)]),/PRIVATE/);
  }
 }
 for(const action of ['research_method_run_dispatch','hub_asset_reviewed','hub_asset_created','hub_asset_submitted','review_kb_doc','local_crf_method_asset_request']){
  assert.notEqual(projectAudit({...row,action}).actionLabel,'其他操作');
 }
 const unexpected={...row,action:'researchhub.intent.unknown',meta:{status:'approved'}};
 assert.equal(projectAudit(unexpected).result,'未记录结果');
 assert.equal(projectProof(unexpected,null).status,'unrecognized');
});
