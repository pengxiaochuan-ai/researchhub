import {validDescriptiveOutputs} from '../../src/formal-methods-session.js';
import {invalid,only,researchError,requestHash,validateMutation} from '../research-studies/contract.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {canonicalReportJson,reportDigest} from './t17-report-content.mjs';
import {readT17Presentation} from './t17-report-presentation.mjs';
import {requireIndependentReviewer} from './t16-runs.mjs';

const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(x);
const deny=()=>{throw researchError(403,'REVIEW_ASSIGNMENT_FORBIDDEN','审核任务无权访问、已过期或已撤回。');};
const stale=()=>{throw researchError(409,'REVIEW_ASSIGNMENT_CHANGED','任务、来源或审核状态已变化，请重新核对。');};
const sha=x=>reportDigest(canonicalReportJson(x));
const fields={
 assign:['runId','artifactId','reviewerId','requestKey'],inspect:['assignmentId'],
 sign:['assignmentId','digest','decision','comment','requestKey'],
 apply:['assignmentId','requestKey'],revoke:['assignmentId','requestKey']
};
function validate(body){
 if(typeof body?.action!=='string'||!Object.hasOwn(fields,body.action))invalid();
 only(body,['action',...fields[body.action]]);
 if(body.action!=='inspect')validateMutation(body);
 if(body.action==='assign'){
  if(!id(body.runId)||!id(body.reviewerId)||body.artifactId!==undefined&&!id(body.artifactId))invalid();
 }else if(typeof body.assignmentId!=='string'||!/^ra-[a-f0-9]{64}$/.test(body.assignmentId))invalid();
 if(body.action==='sign'&&(!['approved','returned'].includes(body.decision)||typeof body.digest!=='string'||
  !/^[a-f0-9]{64}$/.test(body.digest)||typeof body.comment!=='string'||!body.comment.trim()||body.comment.length>1000||body.comment.includes('\0')))invalid();
}
async function identities(tx,s,issuerId,reviewerId){
 requireIndependentReviewer(reviewerId,issuerId);
 const account=(id,role)=>tx.account.findFirst({where:{id,tenantId:s.tenantId,status:'active',role,isTenantAdmin:role==='tenant_admin'},select:{id:true,authVersion:true}});
 const issuer=await account(issuerId,'tenant_admin'),reviewer=await account(reviewerId,'researcher');
 const member=await tx.researchProjectMembership.findFirst({where:{...s,accountId:reviewerId,roleKey:'project_manager',status:'active'}});
 const group=await tx.studyGroupMembership.findFirst({where:{tenantId:s.tenantId,studyGroupId:s.studyGroupId,accountId:reviewerId,status:'active',role:{status:'active'}},include:{role:true}});
 if(!issuer||!reviewer||!member||!group||!Array.isArray(group.role.menuPermissions)||!Array.isArray(group.role.buttonPermissions)||!['workbench','artifacts'].every(k=>group.role.menuPermissions.includes(k))||
    !['study.review','artifact.read'].every(k=>group.role.buttonPermissions.includes(k)))deny();
 return {issuer,reviewer,binding:sha([issuer,reviewer,member.id,member.updatedAt,group.id,group.updatedAt,group.role.id,group.role.updatedAt])};
}
const show=n=>n==null?'不适用':String(n);
function summary(manifest,outputs,presentation){
 const lines=['合成研究 · 已放行数据','按受试者统计，共 '+outputs.rowCount+' 人。'];
 for(const v of presentation.variables){
  const col=outputs.columns[v.key];
  if(!col)stale();
  const values=manifest.rows.map(row=>row.cells.find(c=>c.key===v.key)?.value);
  lines.push('',v.label+(v.unit?'（'+v.unit+'）':''),'原值　'+values.map(show).join('，'),
   '有效 '+col.observed+'　缺失 '+col.missing);
  if(col.type==='number')lines.push('均值 '+show(col.mean)+'　样本标准差 '+show(col.sampleStdDev),
   '中位数 '+show(col.median)+'　范围 '+show(col.min)+' 至 '+show(col.max));
  else lines.push('是 '+col.trueCount+'　否 '+col.falseCount);
 }
 return lines.join('\n');
}

// Only the issuing administrator can revalidate private originals. The reviewer
// sees a digest-bound numeric projection, never the custodian's session or files.
async function target(tx,s,g,load,validateSource){
 const {runId,studyId,artifactId,issuerId}=g;
 const run=await tx.researchMethodRun.findFirst({where:{...s,id:runId,accountId:issuerId,skillKey:'descriptive-statistics'}});
 const basis=run?.dataSources?.analysisBasis,output=run?.artifactRefs?.outputs;
 if(!run||basis?.studyId!==studyId||run.inputSummary?.studyId!==studyId||run.inputSummary.snapshotId!==basis.snapshotId||
    basis.purposeKey!=='synthetic-research-only'||run.environment?.llm!==false||run.environment.workerVersion!=='t19-1'||
    run.executorVersion!=='descriptive-v1'||output?.manifestHash!==basis.manifestHash||output.statisticalUnit!=='subject')stale();
 if(artifactId?run.status!=='completed'||run.reviewStatus!=='confirmed':run.status!=='needs_review'||run.reviewStatus!=='pending_review')stale();
 if(validateSource)await validateSource(run,basis);
 const [snap]=await tx.$queryRaw`SELECT manifest,manifest_hash FROM rh_analysis.snapshot WHERE id=${basis.snapshotId} AND tenant_id=${s.tenantId} AND study_id=${studyId} AND study_group_id=${s.studyGroupId} AND research_project_id=${s.researchProjectId}`;
 const hash=load('research-methods/data-quality-release-policy','canonicalManifestHash');
 const m=snap?.manifest;
 if(!m||hash(m)!==basis.manifestHash||snap.manifest_hash!==basis.manifestHash||m.rows.length!==output.rowCount)stale();
 if(!validDescriptiveOutputs({...run,studyId,outputs:output},{basis,manifest:m}))stale();
 const policy=await tx.studyExecutionPolicyVersion.findFirst({where:{...s,id:basis.executionPolicyVersionId,protocolVersionId:basis.protocolVersionId,status:'approved'}});
 if(!policy)stale();
 const subjects=m.rows.map(r=>r.subjectId);
 const events=await tx.$queryRaw`SELECT id,"subjectId","enrollmentId",sequence,kind,decision,"policyVersionId","effectiveAt" FROM public.study_participation_event WHERE "tenantId"=${s.tenantId} AND "studyGroupId"=${s.studyGroupId} AND "researchProjectId"=${s.researchProjectId} AND "protocolVersionId"=${basis.protocolVersionId} AND "subjectId"=ANY(${subjects}::text[]) ORDER BY "subjectId",sequence`;
 if(hash({policyHash:policy.contentHash,events:events.map(e=>({...e,effectiveAt:new Date(e.effectiveAt).toISOString()})),purposeKey:basis.purposeKey})!==basis.consentViewHash)stale();
 const presentation=await readT17Presentation(tx,s,m,{normalizeSchema:load('study-operations/study-forms-policy','normalizeFormSchema'),canonicalManifestHash:hash});
 let text=summary(m,output,presentation),version;
 if(artifactId){
  const a=await tx.researchArtifact.findFirst({where:{...s,id:artifactId,deletedAt:null,typeKey:'analysis_report',createdBy:issuerId,ownerAccountId:issuerId,status:'in_review',currentVersionNo:1,reviewSubmittedVersionNo:1}});
  if(!a)stale();
  version=await tx.researchArtifactVersion.findFirst({where:{...s,artifactId,versionNo:1,createdBy:issuerId}});
  if(!version||version.contentBlocks?.[0]?.runId!==runId||version.contentHash!==reportDigest(version.contentMd))stale();
  text=a.title+'\n\n'+version.contentMd.split('## 可复核附录')[0].trim();
 }
 return {run,version,contentMd:text,digest:sha([studyId,run,version??null,text])};
}

async function applyDecision(tx,s,g,item,signed,load){
 const ok=signed.decision==='approved',comment=signed.comment;
 const role='researcher',reviewerAccountId=g.reviewerId;
 if(g.artifactId){
  const artifactId=g.artifactId,conclusion=ok?'approved':'changes_requested';
  load('research-artifacts/research-artifact-policy','assertArtifactTransition')('in_review',conclusion);
  const review=await tx.researchArtifactReview.create({data:{...s,artifactId,versionId:item.version.id,reviewerAccountId,roleKey:role,conclusion,comment}});
  await tx.researchArtifact.update({where:{id:artifactId,status:'in_review',currentVersionNo:1},data:{status:conclusion,approvedVersionNo:ok?1:null}});
  return {reviewId:review.id,conclusion};
 }
 const runId=g.runId,conclusion=ok?'confirmed':'returned';
 const last=await tx.researchMethodReview.findFirst({where:{...s,runId},orderBy:{version:'desc'}});
 const review=await tx.researchMethodReview.create({data:{...s,runId,reviewerAccountId,reviewRole:role,conclusion,comment,version:(last?.version??0)+1}});
 await tx.researchMethodRun.update({where:{id:runId,status:'needs_review',reviewStatus:'pending_review',updatedAt:item.run.updatedAt},
  data:{reviewStatus:conclusion,status:ok?'completed':'needs_input',stage:ok?'completed':'review-returned',progressPercent:ok?100:90,completedAt:ok?new Date():null}});
 return {reviewId:review.id,conclusion};
}

// Project-scoped audit rows are append-only. Deterministic keys enforce one
// signature, application and revocation per assignment even across processes.
export function createReviewAssignments({studies,analysis,reports,load}){
 return async (user,studyId,body)=>{
  validate(body);
  return studies.withResearchStudyTransaction(user,studyId,'read',async(tx,ctx)=>{
   if(ctx.studyId!==studyId||user.tenantId!==ctx.tenantId)deny();
   const s={tenantId:ctx.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId};
   await setContext(tx,user,s.studyGroupId,s.researchProjectId);
   await load('common/worker-publication','lockAuthorizationMutation')(tx,s.tenantId);
   const op=body.action,issuing=op==='assign',actor=user.accountId;
   const assignmentId=issuing?'ra-'+requestHash([s,studyId,actor,body.requestKey]):body.assignmentId;
   const eventId=k=>k==='assign'?assignmentId:'ra-'+k+'-'+assignmentId.slice(3);
   const event=k=>'researchhub.analysis.assignment.'+k;
   const get=k=>tx.auditLog.findFirst({where:{...s,id:eventId(k),action:event(k),target:assignmentId}});
   const save=(k,meta)=>tx.auditLog.create({data:{...s,id:eventId(k),action:event(k),accountId:actor,target:assignmentId,meta:{studyId,...meta}}});
   const clock=async()=>Number((await tx.$queryRaw`SELECT (extract(epoch FROM clock_timestamp())*1000)::bigint AS ms`)[0].ms);
   const assigned=await get('assign');
   if(!assigned&&!issuing)deny();
   if(assigned&&(assigned.meta?.studyId!==studyId||assigned.meta.issuerId!==assigned.accountId))deny();
   if(issuing&&assigned&&assigned.meta.command!==requestHash(body))stale();
   const g=assigned?.meta??{studyId,issuerId:actor,reviewerId:body.reviewerId,runId:body.runId,artifactId:body.artifactId??null,
    command:requestHash(body),expiresAt:new Date(await clock()+1800000).toISOString()};
   const custodian=['assign','apply','revoke'].includes(op);
   if((custodian?g.issuerId:g.reviewerId)!==actor)deny();
   const revoked=await get('revoke');
   if(op==='revoke'){
    const admin=await tx.account.findFirst({where:{id:actor,tenantId:s.tenantId,status:'active',role:'tenant_admin',isTenantAdmin:true,authVersion:user.authVersion}});
    if(!admin)deny();
    if(!revoked)await save('revoke',{reviewerId:g.reviewerId,runId:g.runId,artifactId:g.artifactId,requestKey:body.requestKey});
    return {studyId,assignmentId,status:'revoked'};
   }
   const active=async()=>{if(revoked||!(Date.parse(g.expiresAt)>await clock()))deny();};
   await active();
   const people=await identities(tx,s,g.issuerId,g.reviewerId);
   if((custodian?people.issuer:people.reviewer).authVersion!==user.authVersion||assigned&&people.binding!==g.binding)deny();
   const signed=await get('sign'),applied=await get('apply');
   if(signed&&(signed.accountId!==g.reviewerId||signed.meta.digest!==g.digest))deny();
   if(op==='apply'&&!signed)stale();
   const view={studyId,studyTitle:ctx.studyTitle,assignmentId,runId:g.runId,kind:g.artifactId?'report':'run',artifactId:g.artifactId,expiresAt:g.expiresAt};
   if(applied){
    if(op==='inspect'&&signed&&applied.meta.signatureId===signed.id)
     return {...view,contentMd:'审核已完成，原审核内容已收起。',status:'applied',decision:signed.meta.decision,digest:g.digest};
    if(op!=='apply'||applied.meta.command!==requestHash(body))stale();
    return applied.meta.result;
   }
   if(op==='sign'&&(body.digest!==g.digest||signed&&signed.meta.command!==requestHash(body)))stale();
   const check=async(run,basis)=>{
    if(g.artifactId){
     const report=await reports.verifyAssignedReport(tx,user,s,studyId,g.artifactId);
     if(report.run?.id!==run.id)stale();
    }else{
     const source=await analysis.assertCurrent(tx,user,s,studyId,basis.snapshotId,'publish');
     if(sha(source.basis)!==sha(basis))stale();
    }
    await tx.$queryRaw`SELECT id FROM public.research_method_run WHERE "tenantId"=${s.tenantId} AND id=${run.id} FOR UPDATE`;
    if(sha(await tx.researchMethodRun.findFirst({where:{...s,id:run.id}}))!==sha(run))stale();
   };
   const item=await target(tx,s,g,load,custodian?check:null);
   if(assigned&&item.digest!==g.digest)stale();
   await active();
   if(!assigned)await save('assign',{...g,binding:people.binding,digest:item.digest});
   if(op==='sign'&&!signed)await save('sign',{digest:g.digest,command:requestHash(body),decision:body.decision,comment:body.comment.trim(),runId:g.runId,artifactId:g.artifactId});
   if(op==='apply'){
    const review=await applyDecision(tx,s,g,item,signed.meta,load);
    const result={studyId,assignmentId,status:'applied',runId:g.runId,artifactId:g.artifactId,reviewerId:g.reviewerId,...review};
    await active();
    await save('apply',{command:requestHash(body),result,signatureId:signed.id,digest:g.digest});
    return result;
   }
   const decision=signed?.meta.decision??body.decision??null;
   return {...view,digest:item.digest,contentMd:item.contentMd,status:decision?'signed':'pending',decision};
  },{includeOfficial:true});
 };
}
