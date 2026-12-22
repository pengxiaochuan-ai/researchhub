import {hashText} from '../../scripts/knowledge-ai-contract.mjs';
import {excerptOf} from './plan-literature.mjs';
import {certaintyHistory} from './evidence-certainty.mjs';

const schema='rh-excerpt-appraisal.v1';
const domains=['randomization','deviations','missing','measurement','reporting'];
const actions={submit:'pending',approve:'approved',return:'returned',withdraw:'withdrawn'};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const owned=(user)=>({tenantId:user.tenantId,studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId});
const safeId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(v);
const isAdmin=u=>u.role==='tenant_admin'&&u.isTenantAdmin===true;
const actionName=action=>'appraisal_'+action;
const normalized=v=>v.normalize('NFKC').replace(/\s+/g,'').toLowerCase();

const excerptWhere=({tenantId,studyGroupId,researchProjectId})=>({tenantId,studyGroupId,metadataSource:'rh-plan-excerpt-v1',
 reviewed:true,trashedAt:null,status:'published',safetyLevel:'allow',kb:{tenantId,studyGroupId,researchProjectId,visibility:'tenant',ownerAccountId:null}});
const excerptTarget=doc=>JSON.stringify({docId:doc.id,kbId:doc.kbId,version:doc.version,hash:hashText(doc.contentMd)});
const decisions=['approve_plan_excerpt','withdraw_plan_excerpt'];

// The single appraisal and the multi-study candidate list use the same
// canonical source checks. Reapproval of unchanged text starts a new cycle.
function checkedSource(user,doc,chunk,submitted,approved){
 if(!doc.createdBy||doc.title!==doc.literatureTitle||doc.safetyCodes?.length||!submitted||
    approved?.action!=='approve_plan_excerpt'||!approved.accountId||approved.accountId===doc.createdBy)return null;
 const {id}=doc;
 const [quote,label,url]=doc.contentMd.split('\n\n');
 const pmid=url?.match(/\/(?:MED\/)?([1-9]\d{4,9})\/?$/)?.[1];
 const excerpt=url&&excerptOf(doc.kbId,{title:doc.title,quote,url,doi:doc.literatureDoi,pmid});
 if(!excerpt||excerpt.id!==id||excerpt.contentMd!==doc.contentMd||!chunk||chunk.text!==quote)return null;
 const binding={docId:id,kbId:doc.kbId,version:doc.version,chunkId:chunk.id,approvalId:approved.id};
 const stamp=hashText(JSON.stringify([schema,owned(user),binding,excerptTarget(doc),submitted.id,doc.title,doc.updatedAt]));
 return {binding,stamp,title:doc.title,version:doc.version,label,url,quote};
}

async function sourceOf(tx,user,id,error){
 const stale=()=>{throw error('APPRAISAL_SOURCE_CHANGED','摘录的审核、版本或访问范围已变化。请重新打开已审核原文。');};
 const {tenantId,studyGroupId}=user;
 const doc=await tx.knowledgeDoc.findFirst({where:{...excerptWhere(user),id}});
 if(!doc||!doc.createdBy)stale();
 const chunk=await tx.knowledgeChunk.findFirst({where:{tenantId,studyGroupId,docId:id,kbId:doc.kbId,ord:0,reviewed:true}});
 const events={...owned(user),target:excerptTarget(doc)};
 const submitted=await tx.auditLog.findFirst({where:{...events,action:'submit_plan_excerpt',accountId:doc.createdBy},select:{id:true}});
 const approved=await tx.auditLog.findFirst({where:{...events,action:{in:decisions}},
  orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true,action:true,accountId:true}});
 return checkedSource(user,doc,chunk,submitted,approved)??stale();
}

function commandFor(body,source,assess,error){
 const invalid=message=>{throw error('APPRAISAL_INVALID',message,400);};
 const text=(value,min,max)=>{
  if(typeof value!=='string'||value.trim().length<min||value.length>max||/[\u0000-\u001f\u007f<>@]|https?:|\d{11}|病历号|住院号|患者姓名|受试者编号/i.test(value)||assess(value).level!=='allow')
   invalid('请填写本篇研究的结局和具体理由，不要填写身份或联系信息。');
  return value.trim();
 };
 const keys=['stamp','revision','action','outcomeLabel'];
 if(!body||typeof body.action!=='string'||!Object.hasOwn(actions,body.action)||!Number.isSafeInteger(body.revision)||body.revision<0||
    !exact(body,[...keys,body.action==='submit'?'items':'reviewNote']))invalid('请核对评价内容。');
 if(body.stamp!==source.stamp)throw error('APPRAISAL_SOURCE_CHANGED','原文审核或版本已变化，请重新核对。');
 const outcomeLabel=text(body.outcomeLabel,2,100);
 const common={action:body.action,revision:body.revision,outcomeLabel};
 if(body.action!=='submit')return {...common,reviewNote:text(body.reviewNote,4,400)};
 if(!Array.isArray(body.items)||body.items.length!==domains.length)invalid('请逐项评价五个方面。');
 const items=domains.map((domain,i)=>{
  const row=body.items[i];
  if(!exact(row,['domain','risk','reason','quote'])||row.domain!==domain||!['low','concerns','high','unknown'].includes(row.risk)||typeof row.quote!=='string')
   invalid('请逐项选择判断，材料不足时请选择无法判断。');
  const quote=row.quote.trim();
  const start=quote?source.quote.indexOf(quote):0;
  if(row.risk==='unknown'?row.quote!=='':quote.length<4||start<0)
   invalid('有明确判断的项目请引用本次摘录中的连续原句。未报告时请选择无法判断。');
  return {domain,risk:row.risk,reason:text(row.reason,4,400),start,end:quote?start+quote.length:source.quote.length};
 });
 return {...common,items};
}

// Append-only project audit under the native authorization lock. Revisions
// include reviewer decisions to prevent a stale view from approving a resubmit.
async function history(tx,u,source,body,{assess,canonical,error},prefetched){
 const hash=value=>hashText(canonical(value));
 const stale=()=>{throw error('APPRAISAL_CHANGED','评价已变化，请重新核对当前状态。');};
 const deny=()=>{throw error('APPRAISAL_FORBIDDEN','请由另一位有权管理员复核，原作者才能提交修订。',403);};
 const query={...owned(u),target:'excerpt-appraisal:'+source.stamp};
 const logs=prefetched??await tx.auditLog.findMany({where:query,select:{action:true,accountId:true,meta:true}});
 const records=new Map(),requests=new Set();
 function apply(author,meta,action){
  const {decision,digest,...base}=meta;
  if(!author||base.schemaVersion!==schema||hash(base.source)!==hash(source.binding)||!decision||
    !Object.hasOwn(actions,decision.action)||action!==actionName(decision.action)||
    digest!==hash([author,base,decision]))stale();
  const key=normalized(decision.outcomeLabel),previous=records.get(key);
  if(base.previous!==(previous?.digest??null)||decision.revision!==(previous?.revision??0))stale();
  const entry={outcomeLabel:decision.outcomeLabel,digest,state:actions[decision.action],revision:decision.revision+1};
  if(decision.action==='submit'){
   if(previous&&previous.author!==author)deny();
   if(previous&&!['returned','withdrawn'].includes(previous.state))stale();
   records.set(key,{...entry,author,items:decision.items});
  }else{
   if(!previous||previous.outcomeLabel!==decision.outcomeLabel)stale();
   if(author===previous.author)deny();
   if(previous.state!==(decision.action==='withdraw'?'approved':'pending'))stale();
   records.set(key,{...previous,...entry,reviewNote:decision.reviewNote});
  }
  requests.add(hash([author,decision]));
 }
 for(const row of logs.sort((a,b)=>a.meta?.decision?.revision-b.meta?.decision?.revision)){
  if(!row.meta)stale();
  apply(row.accountId,row.meta,row.action);
 }
 if(body!==undefined){
  const decision=commandFor(body,source,assess,error);
  if(decision.action!=='submit'&&!isAdmin(u))deny();
  if(!requests.has(hash([u.accountId,decision]))){
   const previous=records.get(normalized(decision.outcomeLabel))?.digest??null;
   const base={schemaVersion:schema,source:source.binding,previous};
   const meta={...base,decision,digest:hash([u.accountId,base,decision])};
   const action=actionName(decision.action);
   apply(u.accountId,meta,action);
   await tx.auditLog.createMany({data:{...query,accountId:u.accountId,action,meta}});
  }
 }
 const entries=[];
 for(const {author,digest,...entry} of records.values()){
  const mine=author===u.accountId;
  if(!mine&&!isAdmin(u)&&entry.state!=='approved')continue;
  const located=entry.items.filter(i=>i.risk!=='unknown').length;
  entries.push({...entry,located,mine,canReview:isAdmin(u)&&!mine&&entry.state==='pending',canWithdraw:isAdmin(u)&&!mine&&entry.state==='approved'});
 }
 const {binding,...visible}=source;
 return {source:visible,entries};
}

// Batch same-library checks under the caller's existing authorization lock.
// Do not include other excerpts, unapproved decisions or account identifiers
// in the multi-study projection.
async function certaintyCandidates(tx,user,anchor,services){
 const {kbId}=anchor.binding;
 const {tenantId,studyGroupId}=user;
 const docs=await tx.knowledgeDoc.findMany({where:{...excerptWhere(user),kbId,id:{not:anchor.binding.docId}},
  orderBy:{id:'asc'},select:{id:true,kbId:true,title:true,literatureTitle:true,literatureDoi:true,createdBy:true,
   safetyCodes:true,contentMd:true,updatedAt:true,version:true,
   chunks:{where:{tenantId,studyGroupId,kbId,ord:0,reviewed:true},select:{id:true,text:true},take:2}}});
 const sources=[anchor];
 if(docs.length){
  const events=await tx.auditLog.findMany({where:{...owned(user),target:{in:docs.map(excerptTarget)},
   action:{in:['submit_plan_excerpt',...decisions]}},orderBy:[{createdAt:'desc'},{id:'desc'}],
   select:{id:true,target:true,accountId:true,action:true}});
  const firstDecision=new Map(),submitted=new Map();
  for(const e of events){
   if(e.action==='submit_plan_excerpt')submitted.set(e.target,e);
   else if(!firstDecision.has(e.target))firstDecision.set(e.target,e);
  }
  for(const d of docs){
   const target=excerptTarget(d),submission=submitted.get(target);
   if(d.chunks.length!==1||submission?.accountId!==d.createdBy)continue;
   const current=checkedSource(user,d,d.chunks[0],submission,firstDecision.get(target));
   if(current)sources.push(current);
  }
 }
 const byTarget=new Map(sources.map(s=>['excerpt-appraisal:'+s.stamp,[]]));
 const logs=await tx.auditLog.findMany({where:{...owned(user),target:{in:[...byTarget.keys()]}},
  select:{target:true,accountId:true,action:true,meta:true}});
 for(const row of logs)byTarget.get(row.target).push(row);
 const candidates=[];
 for(const source of sources){
  const {source:visible,entries}=await history(tx,user,source,undefined,services,byTarget.get('excerpt-appraisal:'+source.stamp));
  for(const {state,revision,outcomeLabel,items,located,reviewNote} of entries)if(state==='approved'){
   candidates.push({docId:source.binding.docId,...visible,revision,outcomeLabel,items,located,reviewNote});
  }
 }
 return candidates;
}

export function createAppraisalController({ids,prisma,load,require,scopeAllowed,literature,withCurrentKnowledgeRead,canonicalArtifactJson,error}){
 const {Controller,Get,Post,Req,Body,Param}=require('@nestjs/common');
 const denied=()=>{throw error('APPRAISAL_FORBIDDEN','当前身份无法评价本研究的摘录。',403);};
 async function handle(req,docId,body,multi=false){
  const user={...req.user,studyGroupId:load('common/study-group-context','requireStudyGroupHeader')(req.headers['x-study-group-id']),
   researchProjectId:load('common/research-project-context','requireResearchProjectHeader')(req.headers['x-research-project-id'])};
  if(!literature?.authorize||user.tenantId!==ids.tenant||!scopeAllowed(user)||user.role==='platform_admin'||!Number.isInteger(user.authVersion)||
     ![user.accountId,user.studyGroupId,user.researchProjectId].every(safeId)||typeof docId!=='string'||!/^rh-excerpt-[a-f0-9]{64}$/.test(docId))denied();
  return withCurrentKnowledgeRead(prisma,user,async tx=>{
   const nativeAdmin=await load('common/hub-knowledge-admin','authorizeHubKnowledgeAdminRead')(tx,user,user.studyGroupId,user.researchProjectId);
   if(!nativeAdmin){
    const group=await tx.studyGroupMembership.findFirst({where:{tenantId:user.tenantId,studyGroupId:user.studyGroupId,
     accountId:user.accountId,status:'active',studyGroup:{tenantId:user.tenantId,status:'active'},role:{tenantId:user.tenantId,status:'active'}},include:{role:true}});
    if(!group||!load('common/permission-catalog','hasRequiredPermissions')(group.role.buttonPermissions,['knowledge.edit']))denied();
   }
   const source=await sourceOf(tx,user,docId,error);
   await literature.authorize(user,source.binding.kbId,tx);
   const services={assess:literature.assess,canonical:canonicalArtifactJson,error};
   if(!multi)return history(tx,user,source,body,services);
   const candidates=await certaintyCandidates(tx,user,source,services);
   return certaintyHistory({tx,scope:owned(user),accountId:user.accountId,admin:isAdmin(user),source,candidates,body,...services});
  },undefined,'knowledge');
 }
 class AppraisalController{
  read(req,id){return handle(req,id);}
  decide(req,id,body){return handle(req,id,body??null);}
  readCertainty(req,id){return handle(req,id,undefined,true);}
  decideCertainty(req,id,body){return handle(req,id,body??null,true);}
 }
 Controller('research-plan-drafts/evidence-appraisal')(AppraisalController);
 for(const [name,method,path] of [['read',Get,':id'],['decide',Post,':id'],['readCertainty',Get,':id/certainty'],['decideCertainty',Post,':id/certainty']]){
  const proto=AppraisalController.prototype;
  method(path)(proto,name,Object.getOwnPropertyDescriptor(proto,name));
  Req()(proto,name,0);Param('id')(proto,name,1);
  if(method===Post)Body()(proto,name,2);
 }
 return AppraisalController;
}
