import test from 'node:test';
import assert from 'node:assert/strict';
import {HUB_CONTEXT_KEY} from '../../scripts/hub-agent-contract.mjs';
import {protocolPreparation} from '../research-studies/commands.mjs';
import {manualTopics} from './platform-manual.mjs';
import {createGuideStage,guideFromOverview} from './guide-stage.mjs';

const visit={anchor:'enrollment',targetDayOffset:0,windowBeforeDays:0,windowAfterDays:1};
const active={id:'p1',status:'executing',versionNumber:1,visitPlans:[visit]};
const protocol=(status,id='p1')=>({...active,status,id});
const capabilities={canRead:true,canConfigure:true};
const access={canReadVisits:true,canReadAnalysis:true,canReadReports:true};
const overview=(protocols=[active],workflowCapabilities=access)=>({
 study:{id:'study',name:'研究课题'},capabilities,workflowCapabilities,
 preparation:{...protocolPreparation(protocols),protocols}
});
const complete={total:2,completed:2,pendingAnchor:0,due:0};
const task={id:'mine',title:'PrivateSubjectName',status:'open'};
function expectGuide(value,page,topic){
 assert(value.href.startsWith('/pages/'+page+'/?'));
 const url=new URL(value.href,'https://local.invalid');
 assert.equal(url.searchParams.get('studyId'),'study');
 assert.equal(value.topicId,topic);
 assert(manualTopics.some(t=>t.id===value.topicId));
 assert(value.title&&value.path&&value.stage&&value.action&&value.steps.every(Boolean));
 assert.doesNotMatch(JSON.stringify(value),/PrivateSubjectName|secretVisitName|secretIdentifier|https?:/);
 return url;
}

test('S01 preparation guidance distinguishes a missing plan, review, approval and incomplete dates',()=>{
 for(const [versions,id,topic,label] of [
  [[],null,'prepare-study',/准备/],
  [[protocol('pending_review')],'p1','activate-protocol',/准备/],
  [[protocol('approved')],'p1','activate-protocol',/批准/],
  [[{...active,visitPlans:[]}],'p1','prepare-study',/待核对/],
 ]){
  const item=overview(versions);
  const result=guideFromOverview(item);
  assert.match(result.stage,label);
  const url=expectGuide(result,'s11',topic);
  assert.equal(url.searchParams.get('protocolId'),id);
  assert.equal(url.searchParams.get('formalPreparation'),'1');
 }
});
test('execution takes precedence over a newer draft, and a scheduled visit over unrelated tasks',()=>{
 const item=overview([{...protocol('draft','p2'),versionNumber:2},active]);
 const due=guideFromOverview(item,{summary:{total:4,due:2,overdue:1},tasks:[task]});
 expectGuide(due,'s09','follow-up');assert.match(due.steps[0],/逾期 1 次/);
 const pending=guideFromOverview(item,{summary:{total:0,pendingAnchor:1},subjects:{canRead:true}});
 expectGuide(pending,'s09','follow-up');assert.match(pending.stage,/日期待定/);
 const summary={total:4,due:0,completed:1,next:{day:'2027-01-10',planName:'secretVisitName'}};
 const later=guideFromOverview(item,{summary});
 expectGuide(later,'s09','follow-up');assert.match(later.steps[0],/2027-01-10/);
 const tasks=guideFromOverview(item,{summary,tasks:[task]});
 assert.equal(expectGuide(tasks,'s08','follow-up').searchParams.get('taskId'),'mine');
 assert.match(tasks.steps.join(''),/2027-01-10/);
});
test('subject permissions and visit completeness gate links to enrollment and analysis',()=>{
 const item=overview();
 for(const [subjects,hash] of [[{canRead:true,empty:true},''],[{canRead:true,canExecute:false},''],[{canRead:true,canExecute:true},'#enrollment']]){
  const result=guideFromOverview(item,{summary:{total:0},subjects});
  assert.equal(expectGuide(result,'s03','enroll-subject').hash,hash);
 }
 expectGuide(guideFromOverview(item,{summary:{total:0},subjects:{canRead:false}}),'s01','prepare-study');
 expectGuide(guideFromOverview(item,{summary:complete}),'s05','release-data');
 const limited=guideFromOverview(overview([active],{...access,canReadAnalysis:false}),{summary:complete});
 expectGuide(limited,'s11','prepare-study');
 assert.match(limited.stage,/暂无分析权限/);
 assert.match(limited.steps[0],/租户管理员/);
 expectGuide(guideFromOverview(item),'s01','prepare-study');
});

test('v3 takes precedence over a stale v2 review and separates work from visits due today',()=>{
 const v3={...active,id:'v3',versionNumber:3},pending={...protocol('pending_review','v2'),versionNumber:2};
 const item=overview([v3,pending]);
 const summary={total:24,completed:6,due:0,pendingAnchor:0,next:{day:'2027-01-11'}};
 const g=guideFromOverview(item,{summary,tasks:[task]});
 assert.equal(g.scales.href.includes('protocolId=v3'),true);
 assert.match(g.scales.steps.join(''),/新建方案草稿/);
 assert.doesNotMatch(g.scales.steps.join(''),/先核对审核进度/);
 assert.match(g.phaseSummary,/执行方案 v3.*6 ?\/ ?24.*今日暂无待访视/);
 assert.match(g.stage,/本人待办/);
 assert.match(g.phaseSummary,/全研究已排期/);
 assert.match(g.visits.steps.join(''),/读取更多访视/);
 assert.match(g.visits.steps.join(''),/2027-01-11/);
 const newer=guideFromOverview(overview([{...pending,id:'v4',versionNumber:4},v3]));
 assert.match(newer.scales.href,/protocolId=v4/);
 assert.match(newer.scales.steps.join(''),/审核进度/);
 assert.doesNotMatch(newer.phaseSummary,/今日暂无|完成 0/);
});

const user={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project',accountId:'person',authVersion:4};
function fixture(){
 const context={session:HUB_CONTEXT_KEY,bindings:[{id:'study'}],role:'tenant_admin',approved:true,versions:[active],member:true,taskAllowed:true};
 const account={...user,id:user.accountId,tenant:{status:'active'},status:'active',role:'tenant_admin',isTenantAdmin:true};
 const scope={tenantId:user.tenantId,studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId};
 const assertScope=where=>{for(const name in scope)assert.equal(where[name],scope[name]);};
 const tx={
  async $executeRawUnsafe(){},async $executeRaw(){},
  async $queryRawUnsafe(sql){return sql.includes('rh_admission')&&context.approved?[{status:'approved'}]:[];},
  async $queryRaw(sql,...args){
   const s=sql.join('?');
   if(s.includes('SELECT id FROM rh_research.study_binding')){
    assert.deepEqual(args,['tenant','group','project']);
    return context.bindings;
   }
   if(s.includes('SELECT * FROM rh_research.study_binding'))return [{id:'study',execution_project_id:'project',study_group_id:'group',project_intent_id:'intent'}];
   if(s.includes('SELECT * FROM rh_research.project_intent'))return [{id:'intent',title:'研究课题 [查看](https://example.org)'}];
   if(s.includes('FROM rh_research.hub_role'))return [];
   if(s.includes('WITH scoped AS'))return [{...complete,day:null}];
   assert.fail('unexpected SQL');
  },
  session:{findFirst:async({where})=>{
   assertScope(where);assert.equal(where.id,'session');assert.equal(where.accountId,user.accountId);
   assert.equal(where.agentId,'agent');assert.equal(where.status,'active');assert.equal(where.deletedAt,null);
   return {contextKey:context.session};
  }},
  account:{findFirst:async()=>({...account,role:context.role,isTenantAdmin:context.role==='tenant_admin'})},
  researchProject:{findFirst:async()=>({id:'project'})},studyGroup:{findFirst:async()=>({id:'group'})},
  researchProjectMembership:{findFirst:async()=>context.member?{roleKey:'member'}:null},
  studyGroupMembership:{findFirst:async()=>({role:{tenantId:'tenant',status:'active',menuPermissions:['workbench']}})},
  studyProtocolVersion:{findMany:async({where})=>{assertScope(where);assert.equal(where.acceptanceFixture,false);return context.versions;}},
  subjectVisit:{findMany:async({where})=>{assertScope(where);return [];}},
  studyTask:{findMany:async({where})=>{assertScope(where);assert.equal(where.assigneeAccountId,user.accountId);return [{...task,name:task.title}];}},
 };
 const prisma={withTenantTransaction:async(t,g,r,fn)=>{assert.equal(t,'tenant');return fn(tx);}};
 const config={scope:{product:'researchhub',allowedTenantIds:['tenant']}};
 const load=(_module,name)=>async(_tx,actor)=>{
  if(name==='authorizeFormalResponse')return actor;
  assert.equal(name,'assertStudyTaskAuthority');
  if(!context.taskAllowed)throw Object.assign(Error(),{status:403});
  return {actorAccountId:user.accountId};
 };
 const stage=createGuideStage({config,prisma,agentId:'agent',load,lock:async()=>{},authorize:async()=>{}});
 return {context,tx,stage};
}
test('live reads only for the exact authorized conversation, even on refresh, without task text',async()=>{
 const {stage,context,tx}=fixture();
 expectGuide(await stage(user,'session'),'s08','follow-up');
 context.taskAllowed=false;
 expectGuide(await stage(user,'session',tx),'s05','release-data');
 context.role='researcher';
 expectGuide(await stage(user,'session',tx),'s11','prepare-study');
 context.member=false;
 assert.equal(await stage(user,'session'),null);
 context.member=true;context.approved=false;
 assert.equal(await stage(user,'session'),null);
 context.approved=true;context.session='kb:private';
 assert.equal(await stage(user,'session'),null);
 context.session=HUB_CONTEXT_KEY;
 context.bindings=[{id:'study'},{id:'second'}];
 assert.equal(await stage(user,'session'),null);
 context.bindings=[];
 assert.equal(await stage(user,'session'),null);
 assert.equal(await stage({...user,researchProjectId:null},'session'),null);
});

test('a follow-up about the next visit does not treat an open task as a due visit or imply permission',()=>{
 const state=guideFromOverview(overview(),{summary:{total:12,completed:3,due:0,pendingAnchor:0,next:{day:'2027-01-11'}},tasks:[task]});
 assert.match(state.href,/s08/);
 assert.match(state.visits.href,/s09/);
 assert.match(state.visits.steps.join(''),/2027-01-11/);
 assert.doesNotMatch(state.visits.steps.join(''),/今日待访视/);
 assert.match(state.results.href,/s06/);
 assert.match(state.reports.href,/s10/);
 assert.match(state.results.path,/阶段成果/);
 assert.match(state.results.steps.join(''),/整研究批次/);
 assert.match(state.reports.steps.join(''),/近期报告/);
 const denied=guideFromOverview(overview([active],{canReadAnalysis:false,canReadReports:false,canReadVisits:false}));
 assert.doesNotMatch(JSON.stringify(denied),/s06|s10|s09|2027-01-11/);
});

test('active visit exceptions preempt tasks, but do not suppress independent analysis blockers',()=>{
 const summary={due:3,completed:2,total:9},analysisAlerts={state:'blocked',message:'尚无对应放行'};
 const next=guideFromOverview(overview(),{summary,tasks:[task],visitAlerts:{overdue:1,missing:2},analysisAlerts});
 expectGuide(next,'s09','follow-up');
 assert.match(next.steps.join(''),/1 次.*超窗.*2 份.*尚无对应放行.*倒填/);
 assert.match(next.missing.steps.join(''),/自填.*独立审阅/);
 assert.match(next.stats.href,/s05/);
 assert.match(next.alerts.steps.join(''),/超窗.*必采表单.*放行/);
 const denied=guideFromOverview(overview([active],{...access,canReadVisits:false,canReadAnalysis:false}),{visitAlerts:{overdue:20,missing:40},analysisAlerts});
 assert.doesNotMatch(JSON.stringify(denied),/20 次|40 份|s05|s09|尚无对应放行/);
 assert.match(denied.alerts.steps.join(''),/无法核实/);
 assert.match(guideFromOverview(overview([])).missing.steps.join(''),/尚无执行/);
});

test('an expired visit already in progress is not double-counted as queued overdue',()=>{
 const g=guideFromOverview(overview(),{summary:{due:6,overdue:1},visitAlerts:{overdue:6,started:5,missing:9}});
 for(const x of [g,g.overdue,g.visits,g.alerts])assert.match(x.steps.join(''),/6 次.*超窗.*1 次标为「逾期」.*5 次仍为「进行中」/);
 assert.match(g.overdue.steps.join(''),/继续原记录/);
});
