import {isHubConversation} from '../../scripts/hub-agent-contract.mjs';
import {methodsUrl} from '../../src/formal-methods-session.js';
import {formalTasksUrl} from '../../src/formal-tasks-session.js';
import {formalUrl,selectFormalProtocol} from '../../src/formal-preparation-session.js';
import {researchStudyUrl} from '../../src/research-projects-session.js';
import {subjectUrl} from '../../src/research-subjects-session.js';
import {overviewProgress} from '../../src/study-overview-progress.js';
import {studyWorkflowStages} from '../../src/study-workflow-stages.js';
import {createDueVisitsService} from '../research-execution/due-visits.mjs';
import {subjectPermissionsInTx} from '../research-execution/subjects.mjs';
import {resolveAgentStudy} from '../research-studies/agent-conditions.mjs';
import {createResearchStudiesService,protocolPreparation} from '../research-studies/commands.mjs';
import {readMyStudyTasks} from '../research-studies/overview-tasks.mjs';
import {guideChecks} from './guide-alerts.mjs';
import {readGuideVisitAlerts} from './guide-visit-alerts.mjs';
import {readGuideAnalysisAlerts} from './guide-analysis-alerts.mjs';
import {bindHubTransactionScope} from './hub-turn.mjs';

const valid=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(id);
const forbidden=e=>[401,403,404].includes(e?.status??e?.getStatus?.());
const scopeOf=ctx=>({tenantId:ctx.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId});

// Produce one navigation hint, not a claim that the target action will succeed.
// No visit identifiers, names, response content or editable task titles leave this module.
export function guideFromOverview(item,{summary,tasks,subjects,visitAlerts,analysisAlerts}={}){
 const {study,preparation:p,capabilities}=item;
 const studyId=study.id;
 const links=Object.fromEntries(studyWorkflowStages(item,studyId).map(s=>[s.key,s.href]));
 const title=String(study.name??'').replace(/(?:https?:\/\/|www\.)\S+/gi,'').replace(/[\p{Cc}\p{Cf}<>*_#~`[\]\\]/gu,' ').trim().slice(0,180)||'当前课题';
 const version=p.executingProtocol?.versionNumber;
 const phaseSummary=[
  Number.isSafeInteger(version)?'执行方案 v'+version:'',
  Number.isSafeInteger(summary?.total)&&Number.isSafeInteger(summary?.completed)&&summary.total>0?'全研究已排期访视完成 '+summary.completed+' / '+summary.total+' 次':'',
  summary?.due===0?'今日暂无待访视':''
 ].filter(Boolean).join(' · ');
 // Match the alternative version offered by S11. An older unreviewed
 // submission does not block revision of an already executing protocol.
 const alternative=capabilities.canConfigure&&selectFormalProtocol(p.protocols.filter(v=>
  v.status==='draft'||v.status==='pending_review'&&(!version||v.versionNumber>version)
 )).protocol;
 const draft=alternative?.status==='draft',review=alternative?.status==='pending_review';
 const scales={
  href:alternative?formalUrl('s11',studyId,alternative.id):links.prepare,topicId:'visit-scales',
  stage:p.label,action:draft?'继续配置访视与量表':review?'查看待审方案 v'+alternative.versionNumber:'核对方案与量表',
  path:'研究概览 → '+(p.executingProtocol?'执行方案':'准备研究')+' → 访视安排',
  steps:!capabilities.canConfigure?['你可以查看方案。需要调整时，请联系有方案配置权限的负责人。']:
    review?['已有方案待审核，请先核对审核进度。不要重复提交或直接修改执行版。']:
    [draft?'继续已有草稿，避免重复新建。':p.executingProtocol?'当前执行版只读。如需调整，点「新建方案草稿」，保留现有入组记录。':'在方案草稿中安排访视。',
     '选中要安排的访视，搜索量表名称并核对版本，再选择必采要求和允许的填写方式。保存后按流程送审，审核启用后才能用于采集。']
 };
 const results=links.analysis?{
  href:methodsUrl(studyId),topicId:'run-analysis',stage:p.label,action:'查看近期运行',path:'研究概览 → 阶段成果 → 分析结果',
  steps:['单项计算请在「近期分析运行」中核对方案版本、来源和样本范围。整研究批次请从研究概览上方的「分析结果」进入。如结果待审核，请交有审核权限的独立人员复核。不要为查看结果重复计算。','结果审核通过后，再进入「审核交付」核对报告。']
 }:{href:researchStudyUrl(studyId),topicId:'prepare-study',stage:p.label,action:'返回研究概览',path:'研究概览 → 分析结果',
  steps:['本人暂无分析权限。请联系租户管理员核对统计分析授权。']};
 const reports=links.delivery?{
  href:links.delivery,topicId:'save-report',stage:p.label,action:'查看研究报告',path:'研究概览 → 审核交付',
  steps:['在「近期报告」中选择报告，核对方案版本、关联结果和审核状态。已有待审稿时，请独立审核人复核，不重复送审。','如尚无报告，请先核对统计结果是否已审核通过。']
 }:{href:researchStudyUrl(studyId),topicId:'prepare-study',stage:p.label,action:'返回研究概览',path:'研究概览 → 审核交付',
  steps:['本人暂无报告查看权限。请联系研究负责人核对分工和授权。']};
 const schedule=summary?.next?.day?'下批访视预计在 '+summary.next.day+'，请按实际时间窗安排。':'';
 const visits=links.visits&&summary?{
  href:links.visits,topicId:'follow-up',stage:p.label,action:'查看访视安排',path:'研究概览 → 访视与采集',
  steps:[...(summary.due?['今日待访视 '+summary.due+' 次。请先核对已开始和逾期的记录。']:[]),
   ...(summary.pendingAnchor?['仍有访视日期待定，请先核对起始事件。']:[]),
   schedule||(summary.total>0&&summary.completed===summary.total&&!summary.pendingAnchor?'已排期访视全部完成。':'目前没有可确认的后续访视日期。'),
   ...(schedule&&summary.total>1?['在「随访安排」用「查找访视」按日期筛选。若尚有未加载的记录，请点「读取更多访视」。']:[]),
   '请核对允许时间窗、必填量表和必采原件。不要提前录入或重复采集。']
 }:{href:links.prepare,topicId:'prepare-study',stage:p.label,action:'核对访视计划',path:'研究概览 → 研究方案',
  steps:['暂时无法核对实际排期。请先核对方案、入组状态和本人访视查看权限。']};
 const {warnings,urgent,...checks}=guideChecks({links,stage:p.label,summary,visitAlerts,analysisAlerts,scales,visits,results,executing:Boolean(p.executingProtocol)});
 if(urgent)visits.steps.unshift(...warnings.slice(0,Number(visitAlerts.overdue>0)+Number(visitAlerts.missing>0)));
 const hint=(stage,action,path,topicId,href,...steps)=>({studyId,title,phaseSummary,stage,action,path:'研究概览 → '+path,topicId,href,steps:[...warnings,...steps],scales,results,reports,visits,...checks});
 const progress=overviewProgress(item);
 if(progress.preparing){
  const approved=p.status==='protocol_approved'&&p.protocols.find(x=>protocolPreparation([x]).status==='protocol_approved');
  const protocol=p.executingProtocol||approved||selectFormalProtocol(p.protocols).protocol;
  const href=formalUrl('s11',studyId,protocol?.id);
  const ready=approved||protocol?.status==='pending_review';
  const action=approved?'核对方案启用条件':protocol?.status==='pending_review'?'查看方案审核进度':
   capabilities.canConfigure?'核对访视与量表':'查看研究方案';
  return hint(p.label,action,'准备研究',ready?'activate-protocol':'prepare-study',href,
   capabilities.canConfigure||ready?progress.detail:'请核对当前方案，由有配置权限的负责人完善并送审。');
 }
 const overview=researchStudyUrl(studyId);
 if(urgent)return hint('方案执行中 · 访视待处理',urgent.action,'访视与采集','follow-up',links.visits,...urgent.steps.slice(1));
 if(summary?.due>0&&links.visits){
  return hint('方案执行中 · 有待访视','查看待访视','访视与采集','follow-up',links.visits,
   '今日待访视 '+summary.due+' 次。'+(summary.overdue?'其中逾期 '+summary.overdue+' 次，请先核对超窗原因。':'核对访视时间窗和本次必采项。'),
   '打开对应访视，已开始的采集请继续原记录。已提交的表单请交独立人员审阅。');
 }
 if(summary?.pendingAnchor>0&&links.visits){
  return hint('方案执行中 · 访视日期待定','核对访视日期','访视与采集','follow-up',links.visits,
   '有 '+summary.pendingAnchor+' 次访视待确定日期。请核对入组等起始事件和方案时间窗，日期确定后再安排采集。');
 }
 if(summary?.total===0&&subjects?.canRead){
  const directory=subjectUrl('s03',studyId);
  if(subjects.empty)return hint('方案执行中 · 尚未建档','查看受试者列表','受试者与数据 → 受试者列表','enroll-subject',directory,
   subjects.canCreate?'核对课题内编号，确认无重复后建档。':'请联系有权限的成员按课题内编号建档。','建档后仍需分别核对筛选、研究同意和数据用途同意。');
  const label=subjects.canExecute?'入组管理':'受试者列表';
  return hint('方案执行中 · 待核对入组','查看'+label,'受试者与数据 → '+label,'enroll-subject',directory+(subjects.canExecute?'#enrollment':''),
   '目前没有已排期访视。先核对已有档案，避免重复建档。',
   subjects.canExecute?'逐项核对筛选、研究同意及数据用途同意，符合条件后确认入组。':'请由有执行权限的成员核对筛选与各项同意。');
 }
 const task=tasks?.[0];
 if(task&&valid(task.id)){
  return hint('方案执行中 · 有本人待办','核对本人待办','我的待办','follow-up',formalTasksUrl({studyId},task.id),
   task.status==='blocked'?'先核对受阻原因，再联系负责人处理。':'请先查看任务的关联记录。如果显示「访视已完成，任务待核对」，点「核对关联访视」，不要重新采集。',
   ...(schedule?[schedule]:[]));
 }
 if(schedule&&links.visits){
  return hint('方案执行中 · 等待后续访视','查看访视安排','访视与采集','follow-up',links.visits,
   schedule,'提前核对下一次的表单、必采原件和人员分工。');
 }
 if(summary?.completed>0&&summary.completed===summary.total&&!summary.pendingAnchor){
  if(!links.analysis)return hint('已排期访视全部完成 · 本人暂无分析权限','核对执行方案','执行方案','prepare-study',links.prepare,
   '请联系租户管理员，核对本课题的统计分析权限。无需重新采集，也无需为此开通受试者档案权限。',
   '可先核对方案中的统计计划。获得分析权限后，从研究概览进入「分析结果」，检查数据是否已放行。');
  return hint('已排期访视全部完成','核对分析计划与数据','分析结果','release-data',links.analysis,
   '请核对获批分析计划、数据完整性和放行状态。已有计算结果时先查看结果，不重复启动。');
 }
 if(!summary&&links.analysis&&!links.visits){
  return hint(p.label,'查看分析计划','分析结果','run-analysis',links.analysis,
   '请核对获批分析计划及已放行数据。当前无法核实访视完成情况。');
 }
 return hint(p.label,'查看研究概览','执行方案','prepare-study',overview,
  summary?'核对执行方案、访视进度和当前分工。':'当前无法核对访视进度，请核对执行方案和本人权限。');
}

async function optionalRead(read){
 try{return await read();}catch(e){if([403,404].includes(e?.status??e?.getStatus?.()))return null;throw e;}
}

// Join the caller's locked transaction when available. Never nest a study transaction
// or look up a project by a title, group default or first accessible membership.
export function createGuideStage({prisma,config,lock,load,authorize,agentId,getAgentAnalysis}){
 let studies;
 return async function stage(user,sessionId,tx,{verifyRelease=false}={}){
  if(![user?.tenantId,user?.accountId,user?.studyGroupId,user?.researchProjectId].every(valid)||
     !Number.isSafeInteger(user.authVersion)||user.authVersion<0||sessionId!==undefined&&!valid(sessionId))return null;
  studies??=createResearchStudiesService({prisma,scope:config.scope,lockAuthorization:lock,
   createResearchProject:()=>{throw Error('READ_ONLY');}});
  async function read(db,principal){
   const actor={...principal,studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId};
   await bindHubTransactionScope(db,actor);
   await authorize(actor,db);
   if(sessionId!==undefined){
    const where={tenantId:actor.tenantId,accountId:actor.accountId,studyGroupId:actor.studyGroupId,researchProjectId:actor.researchProjectId,
     id:sessionId,agentId,status:'active',channel:'knowledge',deletedAt:null};
    const session=await db.session.findFirst({where,select:{contextKey:true}});
    if(!isHubConversation(session?.contextKey))return null;
   }
   const access=await resolveAgentStudy(db,actor,studies);
   if(!access)return null;
   const {ctx,principal:current}=access;
   const {studyId,capabilities,workflowCapabilities}=ctx,scope=scopeOf(ctx);
   const protocols=await db.studyProtocolVersion.findMany({where:{...scope,acceptanceFixture:false},
    select:{id:true,status:true,versionNumber:true,visitPlans:{select:{anchor:true,targetDayOffset:true,windowBeforeDays:true,windowAfterDays:true}}},
    orderBy:{versionNumber:'desc'}});
   const preparation={...protocolPreparation(protocols),protocols};
   const item={study:{id:studyId,name:ctx.studyTitle},capabilities,workflowCapabilities,preparation};
   if(preparation.status!=='protocol_executing')return guideFromOverview(item);
   const checkStats=summary=>workflowCapabilities.canReadAnalysis&&getAgentAnalysis?
    readGuideAnalysisAlerts(db,current,ctx,{load,summary,protocolVersionId:preparation.executingProtocol?.id,getAgentAnalysis:verifyRelease?getAgentAnalysis:undefined}):null;
   if(!workflowCapabilities.canReadVisits)return guideFromOverview(item,{analysisAlerts:await checkStats()});
   const visits=createDueVisitsService({
    studies:{withResearchStudyTransaction:(u,id,mode,fn)=>{
     if(u!==current||id!==studyId||mode!=='read')throw Error('GUIDE_STUDY_MISMATCH');
     return fn(db,ctx);
    }},
    core:{authorize:load('study-operations/formal-response-authority','authorizeFormalResponse')}
   });
   const result=await optionalRead(()=>visits.list(current,studyId,{limit:'1'}));
   const summary=result?.summary;
   const subjects=summary?.total===0&&!summary.pendingAnchor?await optionalRead(()=>subjectPermissionsInTx(db,current,ctx)):null;
   if(subjects?.canRead)subjects.empty=!await db.subject.findFirst({where:{...scope,deletedAt:null,acceptanceFixture:false},select:{id:true}});
   let tasks;
   if(!summary?.due&&!summary?.pendingAnchor&&!(summary?.total===0&&subjects?.canRead)){
    const auth=await optionalRead(()=>load('study-operations/study-task-authority','assertStudyTaskAuthority')(db,current,scope,'read'));
    if(auth?.actorAccountId===current.accountId){
     tasks=await readMyStudyTasks(db,scope,current.accountId);
    }
   }
   const visitAlerts=await readGuideVisitAlerts(db,current,ctx,{load,summary});
   const analysisAlerts=await checkStats(summary);
   return guideFromOverview(item,{summary,tasks,subjects,visitAlerts,analysisAlerts});
  }
  try{return tx?await read(tx,user):await studies.withPreparationTransaction(user,read);}
  catch(e){if(forbidden(e))return null;throw e;}
 };
}
