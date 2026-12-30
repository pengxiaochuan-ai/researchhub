// Display only values whose meaning is defined by the original audit writer.
// Neither free text nor the current target state can fill a historical gap.
const accounts={active:'启用',disabled:'停用',deleted:'已删除'};
const members={active:'在组',disabled:'已停用'};
const roles={project_manager:'研究负责人',researcher:'科研人员',data_manager:'数据管理员'};
const task={pending:'待处理',not_started:'未开始',in_progress:'进行中',blocked:'受阻',completed:'已完成',cancelled:'已取消',pending_review:'待审核',returned:'已退回'};
const visit={planned:'计划中',scheduled:'已安排',pending:'待访视',in_progress:'进行中',completed:'已完成',missed:'未完成',cancelled:'已取消',skipped:'已跳过'};
const protocol={draft:'草稿',pending_review:'待审核',approved:'已批准',executing:'执行中',archived:'已归档'};
const report={in_review:'审核中',approved:'已批准',changes_requested:'待修改',released:'已发布'};
const plan={pending_review:'待审核',approved:'已批准',revoked:'已撤销'};
const intent={draft:'草稿',study_created:'已建立研究',deleted:'已删除'};
const academic={draft:'草稿',published:'已发布',withdrawn:'已撤下',deleted:'已删除'};
const admission={pending:'待审核',needs_information:'待补充',approved:'已通过',rejected:'未通过'};
const access={grant:'已补齐',revoke:'已撤回'};
const lookup=(map,value)=>typeof value==='string'&&Object.hasOwn(map,value)?map[value]:null;
const count=value=>Number.isSafeInteger(value)&&value>=0?String(value):null;
const tokens=value=>typeof value==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(value)?value:null;
const daily=value=>value===null?'未设置':tokens(value);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const knownEvents={
 // In the core login writer the token has been signed. This does not establish
 // that the client received it or completed subsequent navigation.
 login:'身份验证通过',logout:'已退出登录','researchhub.session.logout':'已退出登录',
 knowledge_session_create:'已新建对话',knowledge_message_enqueue:'请求已排队',session_create:'已新建会话',
 create_subject:'已建立档案','researchhub.subject.create':'已保存建档回执',
 subject_detail_read:'已记录查阅',raw_data_content_read:'已记录查阅',
 'researchhub.analysis.report.download':'已记录下载请求',
 'researchhub.analysis.job.dispatch':'已分发任务','researchhub.analysis.job.runtime-failure':'运行失败',
 'hub.token.attempt.started':'已登记调用请求','hub.token.attempt.unknown':'用量待核对','hub.token.execution.inconsistent':'用量待核对',
 session_message:'已记录消息',create_research_project:'已创建研究项目','researchhub.study.create':'已建立研究',
 'hub.token.execution.sealed':'已固定本次用量记录','hub.token.attempt.completed':'已收到用量记录',
 token_quota_reconciliation_required:'待对账',token_quota_reconciliation_released:'已解除预留',token_quota_reconciliation_settled:'已结算',
 grant_account_token_quota:'已登记额度调整',grant_tenant_token_quota:'已登记额度调整',
 study_visit_complete:'已完成访视','researchhub.visit.review.claim':'已领取审阅项','researchhub.visit.review.batch':'已创建审阅批次',
 hub_media_ingest_quality_recorded:'已记录质控结果',hub_media_ingest_quality_started:'已启动质控',hub_media_ingest_quality_failed:'质控未完成',
 hub_media_ingest_committed:'已归档',hub_media_ingest_planned:'已生成归档计划',hub_media_checked:'已检查附件',hub_media_archived:'已保存附件',
 'researchhub.form.assign':'已分配表单',form_assignment_create:'已建立填写任务','researchhub.participation.enroll':'已办理入组',
 study_enroll:'已登记入组','researchhub.participation.record':'已登记核对结果',study_participation_record:'已保存参与记录',
 study_protocol_activate:'已启用方案',study_protocol_approve:'已批准方案',study_protocol_create:'已创建方案版本',
 'researchhub.protocol.policy.save':'已保存执行规则','researchhub.protocol.update':'已保存方案','researchhub.protocol.create':'已创建方案',
 research_method_run_publish:'结果待审核',research_method_run_dispatch:'已分发计算',research_method_run_create:'已创建计算任务',research_method_run_failed:'计算失败',
 hub_asset_created:'已登记资产',hub_asset_submitted:'待审核',hub_asset_revised:'已保存修订',hub_asset_released:'已发布',
 hub_asset_trashed:'已移至回收站',hub_asset_restored:'已恢复',hub_asset_cited:'已记录引用',hub_asset_grant_revoked:'已撤回许可',
 'researchhub.analysis.report.export_ready':'导出文件已就绪','researchhub.analysis.report.export':'已提交导出申请',
 'researchhub.analysis.report.create':'报告待审核','researchhub.analysis.report.release':'已发布',
 'researchhub.analysis.release':'数据已放行','researchhub.analysis.plan.submit':'统计计划待审核',
 'researchhub.full.analysis.release':'数据已放行','researchhub.full.analysis.plan.submit':'统计计划待审核',
 local_crf_method_failed:'计算失败',local_crf_method_create:'已创建统计任务',local_crf_method_result:'已保存计算结果',
 local_crf_method_report:'已保存统计报告',local_crf_method_asset_create:'已登记统计资产',local_crf_method_asset_notes:'已保存备注',
 local_execution_preparation_saved:'已保存执行准备',local_execution_preparation_rebound:'已更新关联',
 create_kb:'已创建知识库',create_kb_doc:'已新建资料',update_kb_doc:'已保存资料',queue_kb_import:'已加入导入队列',
 trash_kb_doc:'已移除资料',restore_kb_doc:'已恢复资料',
};
const assessment={submit:'已提交',approve:'已批准',return:'已退回',withdraw:'已撤回'};
const eventResults={
 'researchhub.feature.':{submit:'已申请',approve:'已批准',reject:'已退回',extract:'已提取',release:'已放行',pair:'已配对',revoke:'已撤回'},
 'hub.admission.':{register:'待审核',legacy_confirmed:'已确认',approve:'已通过',reject:'未通过',needs_information:'待补充',supplement:'待审核',resubmit:'待审核'},
 'hub.academic.':{create:'已创建',save:'已保存',publish:'已发布',withdraw:'已撤下',delete:'已删除'},
 'researchhub.intent.':{create:'已新建草稿',update:'已保存',delete:'已删除'},
 'researchhub.visit.':{start:'已开始',complete:'已完成',reverify:'已复核'},
 'researchhub.analysis.job.':{create:'已提交',cancel:'已登记取消'},
 'researchhub.crf.':{submit:'待审核',publish:'已发布',return:'已退回'},
 'researchhub.asset_ai_consent_':{grant:'已同意',revoke:'已撤回'},
 'researchhub.material_ai_':{approve:'已批准',revoke:'已撤回'},
 formal_response_:{draft:'已暂存',submit:'已提交',correct:'已更正',review_approved:'通过审阅',review_returned:'已退回',lock:'已锁定',unlock:'已解锁'},
 formal_data_query_:{create:'已提出',reply:'已回复',close:'已关闭'},
 appraisal_:assessment,certainty_:assessment,
};
for(const [prefix,entries] of Object.entries(eventResults))for(const [code,result] of Object.entries(entries))knownEvents[prefix+code]=result;

export function guideUsage(log){
 const m=log.meta,receipt=m?.providerReceipt;
 if(!log.target||m?.reservationId!==log.target)return null;
 if(log.action==='hub.guide.intent.started')return {result:'已登记请求',fields:[]};
 if(log.action==='hub.guide.intent.settled'){
  if(!m.usageId||!Number.isSafeInteger(m.totalTokens)||m.totalTokens<=0)return null;
  return {result:'已结算',fields:[{label:'结算用量',value:m.totalTokens+' Token'}]};
 }
 if(log.action!=='hub.guide.intent.receipt'||receipt?.provider!=='deepseek')return null;
 const u=receipt.usage;
 const complete=receipt.state==='complete'&&receipt.httpStatus===200&&receipt.redirected!==true&&
  [u?.promptTokens,u?.completionTokens,u?.totalTokens].every(x=>Number.isSafeInteger(x)&&x>=0)&&
  u.totalTokens>0&&u.promptTokens+u.completionTokens===u.totalTokens;
 return complete?{result:'已收到完整用量',fields:[{label:'回执用量',value:u.totalTokens+' Token'}]}:
  {result:'用量待核对',fields:[]};
}

export function describeAudit({action,target,meta}){
 const m=object(meta)?meta:{},changes=[];
 let name=null,result=lookup(knownEvents,action);
 if(action.startsWith('hub.guide.intent.'))result=guideUsage({action,meta:m,target})?.result??'结果待核对';
 // Require exactly one matching change; a malformed duplicate is ambiguous.
 function snapshot(key){
  if(!Array.isArray(m.changes)||m.changes.length>16)return null;
  const rows=m.changes.filter(row=>object(row)&&row.key===key);
  return rows.length===1?rows[0]:null;
 }
 function add(label,before,after){
  if(after===null||before===after)return;
  changes.push({label,before,after});
 }
 function state(label,map,before,after){
  result=lookup(map,after);
  add(label,lookup(map,before),result);
 }
 function status(label,map){
  const row=snapshot('status');
  if(row)state(label,map,row.before,row.after);
 }
 if(action==='update_account'){
  const receipt=m.schemaVersion==='researchhub.account-status.receipt.v1';
  const bound=receipt&&typeof m.targetAccountId==='string'&&m.result?.id===m.targetAccountId;
  const deleted=bound&&m.operation==='delete_account'&&m.result.status==='disabled'&&typeof m.restoreRevocationId==='string'&&m.restoreRevocationId.length>0;
  const value=deleted?'deleted':m.operation?null:bound?m.result.status:!receipt?m.status:null;
  if(value!=='deleted'||deleted){
   name=lookup({deleted:'删除账号',active:'恢复账号',disabled:'停用账号'},value);
   const row=snapshot('status');
   state('账号状态',accounts,row&&row.after===value?row.before:undefined,value);
  }
 }else if(action==='hub.acceptance.g03.disabled_fixture'&&m.disabled===true&&m.synthetic===true){
  result='创建时已停用';
  add('账号状态','尚未创建','停用');
 }else if(action==='pi_project_member_change'){
  const after=m.hubResult??m.after;
  if(after&&(!m.hubResult||after.accountId===target)){
   const before=m.before;
   result=lookup(members,after.status);
   add('成员状态',before===null?'未加入':lookup(members,before?.status),result);
   add('研究角色',before===null?'未分配':lookup(roles,before?.roleKey),lookup(roles,after.roleKey));
  }
 }else if(action==='researchhub.feature_access'&&m.receipt?.accountId===target&&m.requestKey===m.receipt?.requestKey){
  const change=m.receipt?.action,row=snapshot('featureAccess');
  if(m.tool==='descriptive-statistics'){
   name=lookup({grantAnalysis:'补齐分析权限与统计工具',revokeAnalysis:'撤回分析补权',grantStatistics:'开通描述统计工具',revokeStatistics:'撤回描述统计授权'},change);
   result=lookup({grantAnalysis:'已补齐',revokeAnalysis:'已撤回',grantStatistics:'已开通',revokeStatistics:'已撤回'},change);
   if(result&&row?.after===['grantStatistics','grantAnalysis'].includes(change))add('统计工具补权',row.before?'有补权':'无补权',row.after?'有补权':'无补权');
  }else{
   name=lookup({grant:'补齐多模态采集与分析权限',revoke:'撤回多模态补权'},change);
   result=lookup(access,change);
   const enabled=value=>value===true?'有补权':value===false?'无补权':null;
   if(result)add('多模态补权',row?.after===(change==='grant')?enabled(row.before):null,row?enabled(change==='grant'):result);
  }
 }else if(action==='hub.token.account_quota_changed'){
  const nameByAction={grant:'增加账号 Token 额度',reclaim:'收回账号 Token 额度',daily:'调整账号每日 Token 上限'};
  name=lookup(nameByAction,m.input?.action);
  if(name&&m.input.requestKey===m.requestKey&&typeof m.requestKey==='string'){
   if(m.input.action==='daily')add('每日上限（Token）',daily(m.before?.dailyLimit),daily(m.after?.dailyLimit));
   else add('已分配额度（Token）',tokens(m.before?.allocated),tokens(m.after?.allocated));
   if(changes.length)result='额度已调整';
  }
 }else if(action==='hub_asset_reviewed'||action==='hub_asset_decided'){
  result=lookup({approved:'已批准',changes_requested:'待修改',rejected:'未通过'},m.conclusion)??'已保存审核记录，未记录结论';
 }else if(action==='research_method_run_review'){
  result=lookup({confirmed:'已确认',returned:'已退回',needs_input:'待补充'},m.conclusion)??'未记录复核结论';
 }else if(action==='researchhub.visit.review.finished'){
  result=lookup({completed:'已完成审阅项',failed:'未完成审阅项'},m.status);
 }else if(action==='researchhub.full.analysis.review.finished'||action==='researchhub.full.analysis.process.finished'){
  result=lookup({returned:'已返回执行结果',failed:'执行失败',expired:'已过期'},m.status);
 }else if(action==='hub.review.monitor'){
  result=lookup({waiting:'等待下次检索',checking:'开始检查更新',restricted:'访问受限',expired:'追踪已到期',limit:'达到追踪上限',stopped:'已停止追踪'},m.state);
 }else if(action==='hub.review.retrieval'||action.startsWith('hub.review.discovery.')){
  result=lookup({snapshot:'沿用已核对文献',complete:'检索完成',partial:'仅获取部分资料',failed:'检索失败',pending:'等待检索'},action==='hub.review.retrieval'?m.status:m.state);
 }else if(action==='protocol_release_check_run'){
  result=lookup({passed:'核验通过',needs_review:'待复核',blocked:'有阻断项'},m.status);
 }else if(action==='study_visit_complete'&&lookup(visit,m.from)){
  state('访视状态',visit,m.from,'completed');
 }else if(action==='study_protocol_transition')state('方案状态',protocol,m.from,m.to);
 else if(action==='study_visit_update')state('访视状态',visit,m.from,m.to);
 else if(action==='study_task_update')state('任务状态',task,m.from,m.to);
 else if(action.startsWith('researchhub_study_task_')){
  state('任务状态',task,m.fromStatus,m.toStatus);
  add('任务版本',count(m.expectedVersion),count(m.version));
 }else if(action.startsWith('research_identity_')){
  add('资料版本',count(m.baseVersion),count(m.resultVersion));
  if(changes.length)result='已保存';
 }else if(action.startsWith('researchhub.intent.')||action==='researchhub.study.create'){
  const row=snapshot('version');
  status('课题状态',intent);
  if(row||action==='researchhub.intent.update')add('课题版本',count(row?.before),count(row?.after??m.version));
 }else if(action.startsWith('hub.academic.')){
  status('发布状态',academic);
  const row=snapshot('revision');
  if(row)add('内容版本',count(row.before),count(row.after));
 }
 else if(action.startsWith('hub.admission.'))status('加入审核状态',admission);
 else if(action==='researchhub.analysis.plan.review'||action==='researchhub.full.analysis.plan.review'){
  result='已保存审核记录，未记录审核决定';
  status('统计计划状态',plan);
 }
 else if(action==='researchhub.analysis.report.review'||action==='researchhub.analysis.report.release'){
  if(action.endsWith('.review'))result='已保存审核记录，未记录审核决定';
  status('报告状态',report);
 }
 else if(action==='researchhub.hub-role.set'){
  const row=snapshot('status');
  if(row){
   result=lookup({active:'已启用',disabled:'已停用'},row.after);
   add('领域角色状态',row.before===null?'未分配':lookup({active:'已启用',disabled:'已停用'},row.before),result);
  }
 }
 else if(action.startsWith('researchhub.protocol.')){
  // These records are created in the same transaction as the transition.
  if(typeof m.requestKey==='string')result=lookup({
   'researchhub.protocol.submit':'已提交审核','researchhub.protocol.return':'已退回',
   'researchhub.protocol.activate':'已启用','researchhub.protocol.approve':'已批准','researchhub.protocol.check':'已执行方案检查',
  },action)??result;
  status('方案状态',protocol);
 }
 else if(action.startsWith('researchhub.visit.'))status('访视状态',visit);
 else if(action==='researchhub.center.target.confirm'){
  add('计划入组人数',count(m.previousTarget),count(m.target));
  if(changes.length)result='已确认';
 }
 return{name,result,changes};
}
