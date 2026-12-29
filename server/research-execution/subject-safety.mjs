import {randomUUID} from 'node:crypto';
import {invalid,only,researchError,requestHash,validateMutation} from '../research-studies/contract.mjs';
import {getReceipt,saveReceipt} from '../research-studies/repository.mjs';
import {subjectPermissionsInTx} from './subjects.mjs';
import {canReadStudyDataInTx} from './subject-data.mjs';

const action='subject.safety.record';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const text=(x,max)=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=max;
const conflict=()=>{throw researchError(409,'SAFETY_CHANGED','记录已变化，请重新查看不良事件。');};
const denied=()=>{throw researchError(403,'SAFETY_FORBIDDEN','当前账号无权处理该受试者的不良事件。');};
export function validateSafety(body){
 only(body,['requestKey','subjectId','parentId','happened','eventName','serious','severity','outcome','measures']);
 validateMutation(body);
 if(!id(body.subjectId)||!text(body.measures,500))invalid();
 if(body.parentId!==undefined){
  only(body,['requestKey','subjectId','parentId','outcome','measures']);
  if(!id(body.parentId)||!['recovered','residual','other'].includes(body.outcome))invalid();
 }else{
  const d=body.happened;
  if(!text(body.eventName,100)||typeof body.serious!=='boolean'||!['mild','moderate','severe'].includes(body.severity)||
   body.outcome!=='tracking'||typeof d!=='string'||!/^\d{4}-\d\d-\d\d$/.test(d)||!Number.isFinite(Date.parse(d))||
   new Date(d).toISOString().slice(0,10)!==d||d>new Date(Date.now()+8*3600000).toISOString().slice(0,10))invalid();
 }
}
export function createSafetyService(studies){
 const run=(user,studyId,write,fn)=>studies.withResearchStudyTransaction(user,studyId,'read',async(tx,c)=>{
  const p=await subjectPermissionsInTx(tx,user,c);
  if(!p.canRead||(write&&!p.canExecute)||!await canReadStudyDataInTx(tx,user,c))denied();
  await tx.$queryRaw`SELECT set_config('app.rh_safety_study',${studyId},true)`;
  return fn(tx,{tenantId:c.tenantId,studyGroupId:c.studyGroupId,researchProjectId:c.executionProjectId},p);
 });
 return {
  receipt(user,studyId,requestKey){
   validateMutation({requestKey});
   return run(user,studyId,true,async(tx,s)=>{
    const receipt=await getReceipt(tx,user,requestKey);
    if(receipt?.action!==action||receipt.result?.studyId!==studyId||receipt.result?.requestKey!==requestKey||
     receipt.target_id!==receipt.result.subjectId||!await tx.subject.findFirst({where:{...s,id:receipt.target_id,deletedAt:null,acceptanceFixture:false},select:{id:true}}))
      throw researchError(404,'SAFETY_RECEIPT_NOT_FOUND','暂无可确认的保存结果。');
    return receipt.result;
   });
  },
  list(user,studyId,q){
   only(q,['subjectId','before']);
   if([q.subjectId,q.before].some(x=>x!==undefined&&!id(x)))invalid();
   const subject=q.subjectId??null,before=q.before??null;
   return run(user,studyId,false,async(tx,s,p)=>{
    const rows=await tx.$queryRaw`SELECT e.id,e.subject_id AS "subjectId",s."subjectId" AS code,
     e.happened::text AS happened,e.event_name AS "eventName",e.severity,e.serious,e.measures,
     COALESCE(f.outcome,e.outcome) AS outcome,f.measures AS followup,f.created_at AS "updatedAt"
     FROM rh_research.subject_safety e
     JOIN public.subject s ON s.id=e.subject_id AND s."tenantId"=e.tenant_id AND s."studyGroupId"=${s.studyGroupId}
       AND s."researchProjectId"=${s.researchProjectId} AND s."deletedAt" IS NULL AND NOT s."acceptanceFixture"
     JOIN public.study_enrollment n ON n.id=e.enrollment_id AND n."subjectId"=s.id AND n."tenantId"=e.tenant_id AND NOT n."acceptanceFixture"
       AND n."studyGroupId"=s."studyGroupId" AND n."researchProjectId"=s."researchProjectId"
     LEFT JOIN rh_research.subject_safety f ON f.parent_id=e.id AND f.study_id=e.study_id AND f.subject_id=e.subject_id AND f.tenant_id=e.tenant_id
     WHERE e.tenant_id=${s.tenantId} AND e.study_id=${studyId} AND e.parent_id IS NULL
       AND (${subject}::text IS NULL OR e.subject_id=${subject})
       AND (${before}::text IS NULL OR (e.created_at,e.id)<(SELECT b.created_at,b.id FROM rh_research.subject_safety b WHERE b.id=${before} AND b.study_id=e.study_id AND b.tenant_id=e.tenant_id AND b.parent_id IS NULL AND (${subject}::text IS NULL OR b.subject_id=${subject})))
     ORDER BY e.created_at DESC,e.id DESC LIMIT 21`;
    return {studyId,items:rows.slice(0,20),next:rows.length>20?rows[19].id:null,canRecord:p.canExecute};
   });
  },
  record(user,studyId,body){
   validateSafety(body);
   return run(user,studyId,true,async(tx,s)=>{
    const {subjectId,requestKey,parentId=null}=body;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${s.tenantId+':'+user.accountId+':'+requestKey},0))::text`;
    const enrollment=await tx.studyEnrollment.findFirst({where:{...s,subjectId,acceptanceFixture:false,subject:{...s,deletedAt:null,acceptanceFixture:false}},select:{id:true,enrolledAt:true,status:true}});
    if(!enrollment?.enrolledAt)denied();
    const prior=await getReceipt(tx,user,requestKey),hash=requestHash({studyId,...body});
    if(prior){
     if(prior.action!==action||prior.target_id!==subjectId||prior.request_hash!==hash||prior.result?.studyId!==studyId)conflict();
     return prior.result;
    }
    let original=body;
    // Parent rows are append-only. The unique parent constraint arbitrates concurrent outcomes.
    if(parentId){
     [original]=await tx.$queryRaw`SELECT event_name AS "eventName",happened::text AS happened,severity,serious FROM rh_research.subject_safety
       WHERE tenant_id=${s.tenantId} AND study_id=${studyId} AND subject_id=${subjectId} AND enrollment_id=${enrollment.id} AND id=${parentId} AND parent_id IS NULL`;
     if(!original)conflict();
    }else if(!['enrolled','grouped','in_progress'].includes(enrollment.status)||body.happened<new Date(enrollment.enrolledAt.getTime()+8*3600000).toISOString().slice(0,10))conflict();
    const auditId='rh-audit-'+randomUUID(),eventId=randomUUID(),op='rh-op-'+randomUUID();
    await tx.auditLog.createMany({data:{id:auditId,...s,accountId:user.accountId,action:'researchhub.'+action,target:eventId,meta:{studyId,requestKey,parentId}}});
    const written=await tx.$executeRaw`INSERT INTO rh_research.subject_safety(id,tenant_id,study_id,subject_id,enrollment_id,parent_id,happened,event_name,severity,serious,outcome,measures,audit_id)
     VALUES(${eventId},${s.tenantId},${studyId},${subjectId},${enrollment.id},${parentId},${original.happened}::date,${original.eventName},${original.severity},${original.serious},${body.outcome},${body.measures},${auditId})
     ON CONFLICT(parent_id) DO NOTHING`;
    if(written!==1)conflict();
    const result={studyId,subjectId,eventId,requestKey};
    await saveReceipt(tx,user,{id:op,key:requestKey,hash,action,target:subjectId,result,auditId});
    return result;
   });
  }
 };
}
