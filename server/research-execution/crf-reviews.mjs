import {randomUUID} from 'node:crypto';
import {invalid,only,researchError,requestHash} from '../research-studies/contract.mjs';
import {saveReceipt,setContext} from '../research-studies/repository.mjs';
import {currentManager} from './review-queue.mjs';
import {buildCrfSnapshot,publishCrfMaterials} from './crf-materials.mjs';

const valid=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(value);
const reviewId=value=>typeof value==='string'&&/^rh-crf-[0-9a-f-]{36}$/.test(value);
const conflict=message=>{throw researchError(409,'CRF_REVIEW_CHANGED',message);};
const forbidden=()=>{throw researchError(403,'CRF_REVIEW_FORBIDDEN','请由该研究其他有审核权限的人员办理。');};
const missing=()=>{throw researchError(404,'CRF_REVIEW_NOT_FOUND','未找到本次表单审核，请刷新核对。');};
const inaccessible=e=>[403,404].includes(e.status);
const identity=(row,ctx)=>({id:row.id,studyId:ctx.studyId,studyTitle:ctx.studyTitle});
const digest=({studyId,proof,selection,snapshot})=>requestHash({studyId,proof,selection,snapshot});

// A submission is an immutable, explicitly shared projection. A decision is a
// second receipt. Neither endpoint returns the author’s private draft locator.
export function presentCrfReview(row,ctx,user){
 const {proof,snapshot,fingerprint,authorName,submittedAt}=row.result;
 const status=row.decision?.status??(row.stale?'stale':'pending');
 return {...identity(row,ctx),version:proof.version,revisionNo:proof.revisionNo,snapshot,
  fingerprint,authorName,submittedAt,status,canReview:status==='pending'&&user.accountId!==row.actor_id,
  ...(row.decision?{decidedAt:row.decision.decidedAt,reason:row.decision.reason,published:row.decision.published}:{})};
}

export function decisionInput(body){
 only(body,['action','reason','fingerprint']);
 const {action,fingerprint,reason=''}=body;
 if(!['return','publish'].includes(action)||typeof reason!=='string'||reason.includes('\0')||reason.length>500||
    (action==='return'?!reason.trim():!!reason.trim())||typeof fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(fingerprint))invalid();
 return {action,fingerprint,reason:reason.trim()};
}

async function append(tx,user,ctx,{id,key,hash,action,target,result,meta}){
 const auditId='rh-audit-'+randomUUID();
 await tx.auditLog.createMany({data:{id:auditId,tenantId:ctx.tenantId,accountId:user.accountId,
  studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId,action:'researchhub.'+action,target,
  meta:{...meta,requestKey:key,requestHash:hash,authVersion:user.authVersion,studyId:ctx.studyId}}});
 await saveReceipt(tx,user,{id,key,hash,action,target,result,auditId});
}

async function readRows(tx,user,{id=null,authorPlan=null,status=null,cursor=null}){
 // Parameterized predicates keep receipt lookup scoped to the current tenant.
 // Keyset pagination is stable when another reviewer finishes a pending item.
 return tx.$queryRaw`SELECT s.id,s.actor_id,s.result,d.result AS decision,d.actor_id AS reviewer,
   d.request_hash AS decision_hash
  FROM rh_research.operation s
  LEFT JOIN rh_research.operation d ON d.tenant_id=s.tenant_id AND d.target_id=s.id AND d.action IN ('crf.publish','crf.return')
  WHERE s.tenant_id=${user.tenantId} AND s.action='crf.submit'
  AND (${id}::text IS NULL OR s.id=${id})
  AND (${authorPlan}::text IS NULL OR (s.actor_id=${user.accountId} AND s.target_id=${authorPlan}))
  AND (${status}::text IS NULL OR (d.id IS NULL)=(${status}::text='pending'))
  AND (${cursor}::text IS NULL OR (s.created_at,s.id)<(
   SELECT c.created_at,c.id FROM rh_research.operation c
   WHERE c.tenant_id=s.tenant_id AND c.id=${cursor} AND c.action='crf.submit'))
  -- Draft versions are monotone for one author's plan. Timestamps may tie,
  -- and a random id cannot identify which revision supersedes a return.
  -- Keep the review queue ordered by the same keys as its cursor.
  ORDER BY CASE WHEN ${authorPlan}::text IS NOT NULL THEN s.result #> '{proof,version}' END DESC NULLS LAST,
           s.created_at DESC,s.id DESC LIMIT ${status?21:1}`;
}

export function createCrfReviews({studies,policy,readSource}){
 async function permitted(tx,user,studyId){
  const ctx=await studies.resolveResearchStudyInTransaction(tx,user,studyId,'read');
  if(!await currentManager(tx,user,ctx))forbidden();
  return ctx;
 }
 async function forAuthor({tx,user,proof,resolve}){
  const [row]=await readRows(tx,user,{authorPlan:proof.planId});
  if(!row)return null;
  const saved=row.result;
  if(saved.proof.studyGroupId!==proof.studyGroupId||saved.proof.researchProjectId!==proof.researchProjectId)missing();
  let ctx;
  try{ctx=await resolve(saved.studyId);}
  catch(e){if(inaccessible(e)&&saved.proof.version!==proof.version)return null;throw e;}
  return presentCrfReview(row,ctx,user);
 }

 async function submit(current,studyId,selection){
  const {tx,user,proof,config,resolve}=current;
  const ctx=await resolve(studyId);
  const snapshot=buildCrfSnapshot(config,selection,policy);
  const fingerprint=digest({studyId,proof,selection,snapshot});
  const previous=await forAuthor(current);
  if(previous?.version===proof.version){
   if(previous.fingerprint!==fingerprint)conflict('此版表单已送审，请核对原送审记录。');
   return {item:previous};
  }
  await setContext(tx,user,ctx.studyGroupId,ctx.executionProjectId);
  const actor=await tx.account.findFirst({where:{tenantId:user.tenantId,id:user.accountId},select:{displayName:true}});
  const id='rh-crf-'+randomUUID(),submittedAt=new Date().toISOString();
  const result={proof,selection,snapshot,fingerprint,studyId,submittedAt,authorName:actor?.displayName?.trim()||'研究人员'};
  await append(tx,user,ctx,{id,key:'crf-submit-'+requestHash(proof),hash:fingerprint,action:'crf.submit',
   target:proof.planId,result,meta:{reviewId:id,version:proof.version,revisionNo:proof.revisionNo,fingerprint}});
  return {item:presentCrfReview({id,result,actor_id:user.accountId},ctx,user)};
 }

 // The reviewer's target project may not contain the author's private
 // source. Check only the submitted locator, never join against a different
 // project scope. No private source fields are returned to the reviewer.
 async function withAuthor(tx,user,ctx,row,read){
  const account=await tx.account.findFirst({where:{id:row.actor_id,tenantId:user.tenantId,status:'active'},
   select:{id:true,tenantId:true,role:true,isTenantAdmin:true,authVersion:true}});
  if(!account)return false;
  const author={...account,accountId:account.id};
  try{
   return await read(author);
  }finally{
   await setContext(tx,user,ctx.studyGroupId,ctx.executionProjectId);
  }
 }
 async function checkVersion(tx,user,ctx,row){
  if(row.decision)return;
  const {planId,studyGroupId,researchProjectId,version}=row.result.proof;
  row.stale=!await withAuthor(tx,user,ctx,row,async author=>{
   await setContext(tx,author,studyGroupId,researchProjectId);
   const head=await tx.researchArtifact.findFirst({
    where:{tenantId:user.tenantId,id:planId,studyGroupId,researchProjectId,ownerAccountId:author.accountId,deletedAt:null},
    select:{currentVersionNo:true}
   });
   return head?.currentVersionNo===version;
  });
 }

 async function revalidate(tx,user,ctx,row){
  const {proof,selection,fingerprint}=row.result;
  if(row.stale||digest(row.result)!==fingerprint)conflict('执行准备已有变更，请作者核对后重新送审。');
  try{
   const current=await withAuthor(tx,user,ctx,row,async author=>{
    const source=await readSource(tx,author,proof,true);
    await source.resolve(ctx.studyId);
    const snapshot=buildCrfSnapshot(source.config,selection,policy);
    return digest({...row.result,snapshot})===fingerprint;
   });
   if(!current)conflict('表单或授权已变更，请重新送审。');
  }catch(e){
   if([400,401,403,404,409].includes(e.status)||e.code?.startsWith('PLAN_'))conflict('原草稿、资料或授权已变化，请送审人重新核对。');
   throw e;
  }
 }

 function one(principal,studyId,id,decision){
  if(!valid(studyId)||!reviewId(id))invalid();
  return studies.withPreparationTransaction(principal,async(tx,user)=>{
   const ctx=await permitted(tx,user,studyId);
   if(decision)await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${user.tenantId+':'+id},0))::text AS locked`;
   const [row]=await readRows(tx,user,{id});
   if(!row||row.result.studyId!==studyId)missing();
   await checkVersion(tx,user,ctx,row);
   if(!decision)return {item:presentCrfReview(row,ctx,user)};
   if(row.actor_id===user.accountId)forbidden();
   if(row.result.fingerprint!==decision.fingerprint)conflict('审核内容已变化，请重新核对。');
   const hash=requestHash({studyId,id,...decision});
   if(row.decision){
    if(row.reviewer!==user.accountId||row.decision_hash!==hash)conflict('该表单已处理，请核对已处理记录。');
    return {item:presentCrfReview(row,ctx,user)};
   }
   if(row.stale)conflict('草稿版本已更新，请作者重新送审。');
   const publish=decision.action==='publish';
   if(publish)await revalidate(tx,user,ctx,row);
   const published=publish?await publishCrfMaterials(tx,user,ctx,row.result.snapshot,id):undefined;
   const result={status:publish?'published':'returned',studyId,reason:decision.reason,decidedAt:new Date().toISOString(),published};
   await append(tx,user,ctx,{id:'rh-op-'+randomUUID(),key:'crf-decide-'+id,hash,action:'crf.'+decision.action,target:id,
    result,meta:{fingerprint:decision.fingerprint,authorId:row.actor_id,published}});
   return {item:presentCrfReview({...row,decision:result},ctx,user)};
  });
 }

 return {submit,forAuthor,
  detail:(user,studyId,id)=>one(user,studyId,id),
  decide:(user,studyId,id,body)=>one(user,studyId,id,decisionInput(body)),
  list(principal,query){
   only(query,['status','cursor']);
   if(!['pending','processed'].includes(query.status)||query.cursor!==undefined&&!reviewId(query.cursor))invalid();
   return studies.withPreparationTransaction(principal,async(tx,user)=>{
    const rows=await readRows(tx,user,query),items=[],scopes=new Map();
    for(const row of rows.slice(0,20)){
     const {studyId}=row.result;
     if(!scopes.has(studyId)){
      try{scopes.set(studyId,await permitted(tx,user,studyId));}
      catch(e){if(!inaccessible(e))throw e;scopes.set(studyId,null);}
     }
     const ctx=scopes.get(studyId);
     if(ctx){await checkVersion(tx,user,ctx,row);items.push(presentCrfReview(row,ctx,user));}
    }
    return {items,nextCursor:rows.length>20?rows[19].id:null};
   });
  }
 };
}
