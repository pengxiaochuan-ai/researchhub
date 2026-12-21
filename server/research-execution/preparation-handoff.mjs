import {randomUUID} from 'node:crypto';
import {invalid,only,requestHash,researchError} from '../research-studies/contract.mjs';
import * as repository from '../research-studies/repository.mjs';
import {authorizeProtocolConfiguration,normalizeConfiguration,validateProtocolReferences} from './protocols.mjs';
import {listCaptureCandidates} from '../research-capture/forms.mjs';
import {HAMD17_SIMULATION_ALGORITHM} from '../research-capture/hamd17-simulation-policy.mjs';
import {readPreparationBlock,preparationCurrent,assertPreparationIdle} from '../../scripts/research-execution-preparation-contract.mjs';

const action='protocol.preparation.import';
const valid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
const scope=ctx=>({tenantId:ctx.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId});
const conflict=(message,code='PREPARATION_TRANSFER_BLOCKED')=>{throw researchError(409,code,message);};
const denied=()=>{throw researchError(403,'PREPARATION_TARGET_FORBIDDEN','请核对原方案与目标研究的配置权限。');};
const array=(value,max)=>{if(!Array.isArray(value)||value.length>max)invalid();return value;};
const unique=values=>{if(new Set(values).size!==values.length)invalid();return values;};
const idList=(value,max)=>unique(array(value,max).map(k=>{if(!valid(k))invalid();return k;}));
const defaultCode=v=>v.key.toUpperCase();
const sourceKeys=['studyGroupId','researchProjectId','version','revisionNo'];

function integer(value,min){
 if(typeof value!=='number'&&(typeof value!=='string'||!/^(0|[1-9][0-9]*)$/.test(value)))invalid();
 const n=Number(value);
 if(!Number.isSafeInteger(n)||n<min)invalid();
 return n;
}

export function readTransferSelection(body){
 only(body,[...sourceKeys,'planId','forms','outcomeIds','template','anchor']);
 const forms=array(body.forms,64).map(row=>{
  only(row,['formVersionId','visitKeys','required','modes']);
  const modes=idList(row.modes,2),visitKeys=idList(row.visitKeys,4);
  if(!valid(row.formVersionId)||typeof row.required!=='boolean'||!visitKeys.length||!modes.length||modes.some(m=>!['researcher','patient_h5'].includes(m)))invalid();
  return {...row,modes,visitKeys};
 });
 if(!forms.length)conflict('请从已发布的固定版本中选择采集表。');
 unique(forms.map(f=>f.formVersionId));
 if(!['enrollment','randomization','first_intervention','intervention_start'].includes(body.anchor))invalid();
 const outcomeIds=idList(body.outcomeIds,16);
 if(body.template!=null){
  only(body.template,['sourceStudyId','sourceProtocolId','sourceFingerprint','targetFingerprint']);
  if(!valid(body.template.sourceStudyId)||!valid(body.template.sourceProtocolId)||![body.template.sourceFingerprint,body.template.targetFingerprint].every(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)))invalid();
 }
 return {forms,outcomeIds,anchor:body.anchor};
}

// This projection deliberately excludes the private narrative, source excerpts and notes.
export function transferSummary(config,pico){
 const {collection:c,statistics:s}=config;
 if(!c||!s)conflict('请先补充并保存采集要求与统计计划。');
 if(!config.visits.length)conflict('请先添加访视并保存执行准备草稿。');
 if(new Set(config.visits.map(defaultCode)).size!==config.visits.length)conflict('访视编号仅大小写不同，请先修改编号再保存。');
 return {
  title:config.label,purpose:pico.question,populationSummary:c.population,
  methodsSummary:['干预或观察条件　'+pico.i,'对照条件　'+pico.c,'采集流程　'+c.procedure,'评估工具　'+(c.instrument||'待核对固定表单版本'),'质量核对　'+c.quality,
   ...config.outcomes.map(o=>'结局意图　'+[o.label,o.definition,o.unit].filter(Boolean).join(' · '))].join('\n'),
  statisticsSummary:[s.objective,s.population,s.summary,s.comparison,s.missing,s.method].filter(Boolean).join('\n')
 };
}

export function buildFormalConfiguration({config,pico},selection,candidates,mapping={}){
 const byId=new Map(candidates.forms.map(f=>[f.id,f]));
 const forms=selection.forms.map(row=>{
  const form=byId.get(mapping.forms?.[row.formVersionId]??row.formVersionId);
  if(!form||form.simulationOnly||form.scoring?.algorithm===HAMD17_SIMULATION_ALGORITHM)conflict('所选固定表单已不可用或仅供模拟，请重新选择。');
  if(row.modes.some(m=>!form.allowedCaptureModes.includes(m)))conflict('该表单不支持所选采集方式。');
  if(row.visitKeys.some(key=>!config.visits.some(v=>v.key===key)))invalid();
  return {...row,form};
 });
 const visitPlans=[...config.visits].sort((a,b)=>a.order-b.order).map(v=>{
  const selected=forms.filter(f=>f.visitKeys.includes(v.key));
  if(!selected.length)conflict('请为“'+v.name+'”选择适用的采集表。');
  unique(selected.map(f=>f.form.templateId));
  return {code:defaultCode(v),name:v.name,sequence:v.order,anchor:selection.anchor,
   targetDayOffset:v.targetDayOffset,windowBeforeDays:v.windowBeforeDays,windowAfterDays:v.windowAfterDays,
   requirements:selected.map(({form,required,modes})=>({kind:'form_response',code:'F_'+requestHash(form.id).slice(0,16),
    name:form.name,required,config:{formVersionId:form.id,allowedCaptureModes:modes}}))};
 });
 const primaryOutcomes=[],secondaryOutcomes=[];
 for(const id of selection.outcomeIds){
  const o=candidates.outcomes.find(o=>o.id===(mapping.outcomes?.[id]??id));
  const visit=visitPlans.find(v=>v.code===o?.timepointCode);
  if(!o||o.sourceType!=='data_field'||!visit||visit.requirements.filter(r=>byId.get(r.config.formVersionId)?.schema?.fields?.some(f=>f.key===o.dataFieldKey)).length!==1)
   conflict('所选结局需对应同一访视内唯一的固定表单字段，请核对时间点及表单。');
  (o.role==='primary'?primaryOutcomes:secondaryOutcomes).push({outcomeDefinitionId:o.id,versionNumber:o.versionNumber});
 }
 if(!primaryOutcomes.length)conflict('请核对并选择已发布的主要结局。');
 return normalizeConfiguration({...transferSummary(config,pico),primaryOutcomes,secondaryOutcomes,visitPlans});
}

export function createPreparationHandoff({studies,inDraft,core,templates}){
 async function target(tx,user,source,id,linked){
  if(!valid(id)||linked&&linked.id!==id)denied();
  const ctx=await studies.resolveResearchStudyInTransaction(tx,user,id,'configure');
  if(ctx.studyGroupId!==source.studyGroupId||ctx.tenantId!==user.tenantId)denied();
  return authorizeProtocolConfiguration(tx,user,ctx,true);
 }

 function run(principal,planId,source,requestedStudy,fn){
  if(![planId,source.studyGroupId,source.researchProjectId].every(valid))invalid();
  const {studyGroupId,researchProjectId}=source;
  const version=integer(source.version,1),revisionNo=integer(source.revisionNo,1);
  return studies.withPreparationTransaction(principal,async(tx,user)=>{
   await repository.setContext(tx,user,studyGroupId,researchProjectId);
   return inDraft(tx,{...user,studyGroupId,researchProjectId},planId,'artifact.edit',async(_tx,plan,state)=>{
    if(state!=='current'||plan.block.stage!=='protocol_draft'||!plan.block.confirmation?.hash)
     conflict('方案或资料已变化，请先重新核对。');
    const block=readPreparationBlock(plan.block);
    if(!preparationCurrent(block,plan.a.currentVersionNo)||version!==plan.a.currentVersionNo||block.revisionNo!==revisionNo)
     conflict('执行准备草稿已有变更，请刷新后重新核对。','PREPARATION_TRANSFER_STALE');
    if(requestedStudy)try{await assertPreparationIdle(plan,id=>tx.knowledgeChatJob.findUnique({where:{id}}));}
    catch(e){
     if(e.code!=='ERR_ASSERTION')throw e;
     if(e.message==='PREPARATION_JOB_PENDING')conflict('当前方案仍有任务进行中，请稍后重试。');
     conflict('方案任务与当前版本不一致，请先核对原方案。');
    }
    const proof={planId,studyGroupId,researchProjectId,version,revisionNo};
    const key='formal-'+requestHash({actor:user.accountId,...proof});
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${user.tenantId+':'+user.accountId+':'+key},0))::text AS locked`;
    const linked=(await tx.$queryRaw`SELECT id FROM rh_research.study_binding WHERE tenant_id=${user.tenantId} AND execution_project_id=${researchProjectId} AND study_group_id=${studyGroupId}`)[0];
    const resolve=id=>target(tx,user,proof,id,linked);
    const saved=await repository.getReceipt(tx,user,key);
    if(saved){
     if(saved.action!==action||requestedStudy&&(requestedStudy!==saved.result.studyId||saved.request_hash!==requestHash(source)))
      conflict('此版已转为正式方案，请核对已有配置。','PREPARATION_ALREADY_TRANSFERRED');
     const {studyId,protocolId}=saved.result;
     const ctx=await resolve(studyId);
     const live=await tx.studyProtocolVersion.findFirst({where:{...scope(ctx),id:protocolId,acceptanceFixture:false},select:{status:true,versionNumber:true}});
     if(!live)denied();
     return {existing:{studyId,studyTitle:ctx.studyTitle,protocolId,...live}};
    }
    return fn({tx,user,proof,key,linked,resolve,config:block.config,pico:plan.block.pico,basis:block.basis.versionNo});
   });
  });
 }

 return {
  targets(principal,id,query){
   only(query,[...sourceKeys,'offset','search']);
   const offset=integer(query.offset===undefined?0:query.offset,0),search=query.search??'';
   if(typeof search!=='string'||search.length>100||search.includes('\0'))invalid();
   return run(principal,id,query,false,async({tx,user,proof,linked,resolve,config,pico})=>{
    const rows=linked?[linked]:await tx.$queryRaw`SELECT b.id FROM rh_research.study_binding b JOIN rh_research.project_intent p ON b.project_intent_id=p.id AND p.tenant_id=b.tenant_id
     WHERE b.tenant_id=${user.tenantId} AND b.study_group_id=${proof.studyGroupId} AND b.is_default=true AND strpos(lower(p.title),lower(${search}))>0 ORDER BY b.created_at DESC,b.id LIMIT 21 OFFSET ${offset}`;
    const items=[];
    for(const row of rows.slice(0,20)){
     try{
      const ctx=await resolve(row.id);
      items.push({id:ctx.studyId,title:ctx.studyTitle});
     }catch(e){if(linked||![403,404].includes(e.status))throw e;}
    }
    return {items,bound:!!linked,nextOffset:rows.length>20?offset+20:null,summary:transferSummary(config,pico)};
   });
  },
  create(principal,studyId,body){
   if(!valid(studyId))invalid();
   const selection=readTransferSelection(body);
   return run(principal,body.planId,body,studyId,async({tx,user,proof,key,resolve,config,pico,basis})=>{
    const ctx=await resolve(studyId);
    const imported=body.template?await templates.prepareMaterials(tx,user,ctx,body.template,{
     formIds:selection.forms.map(f=>f.formVersionId),outcomeIds:selection.outcomeIds
    }):null;
    if(!imported)await tx.$queryRaw`SELECT id FROM public.research_project WHERE id=${ctx.executionProjectId} AND "tenantId"=${ctx.tenantId} FOR UPDATE`;
    const data=buildFormalConfiguration({config,pico},selection,await listCaptureCandidates(tx,ctx),imported?.mapping);
    await validateProtocolReferences(tx,ctx,data);
    const created=await core.createProtocolVersionInTransaction({...user,...scope(ctx)},data,tx,ctx.studyGroupId,ctx.executionProjectId);
    const fixed=await core.fixedReferenceStatusInTransaction(tx,ctx.tenantId,ctx.studyGroupId,ctx.executionProjectId,created.id);
    if(!fixed.ready)conflict(fixed.issues?.[0]?.message||'固定材料已变化，请重新核对。');
    const auditId='rh-audit-'+randomUUID(),operationId='rh-op-'+randomUUID(),hash=requestHash(body);
    const origin={kind:'preparation',version:proof.version,revisionNo:proof.revisionNo,basis,importedAt:new Date().toISOString(),
     ...(imported?{templateVersion:imported.preview.source.versionNumber,forms:imported.formOrigin,outcomes:imported.outcomeOrigin}:{})};
    const existing={studyId,studyTitle:ctx.studyTitle,protocolId:created.id,status:created.status,versionNumber:created.versionNumber};
    await tx.auditLog.createMany({data:{id:auditId,...scope(ctx),accountId:user.accountId,action:'researchhub.'+action,target:created.id,
     meta:{...proof,studyId,basis,configHash:requestHash(config),requestKey:key,requestHash:hash,authVersion:user.authVersion,template:body.template??null,origin}}});
    await repository.saveReceipt(tx,user,{id:operationId,key,hash,action,target:created.id,result:{...existing,origin},auditId});
    return {existing};
   });
  }
 };
}
