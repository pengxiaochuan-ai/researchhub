import {requestHash,researchError} from '../research-studies/contract.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {qualityVersion,qualityValues} from '../ai-agent/session-raw-quality.mjs';
import {assertFeatureInventory} from './feature-source-service.mjs';
import {getFeatureSetup} from '../../src/analysis-readiness.js';
import {checkFeatureSetup,validSetupDraft} from '../research-execution/feature-setup.mjs';
import {featureVisits,requireFeaturePair,featureAssignment,featureBinding} from './feature-readiness.mjs';
import {guard,stale,deny,modalities} from './feature-flow-contract.mjs';

const unavailable=()=>{throw researchError(409,'FEATURE_STUDY_UNAVAILABLE','请核对当前执行方案、已批准的数据用途和访视安排。');};
export async function currentProtocol(ctx,submittedId){
 const {tx,scope:s,core}=ctx;
 const [protocol,other]=await tx.studyProtocolVersion.findMany({where:{...s,status:'executing',acceptanceFixture:false},take:2,select:{id:true}});
 if(!protocol||other||submittedId&&submittedId!==protocol.id)unavailable();
 const protocolVersionId=protocol.id;
 await core.featureAuthority.approvedPolicy(tx,s,{protocolVersionId});
 const plans=await tx.visitPlan.findMany({where:{...s,protocolVersionId},orderBy:{sequence:'asc'},
  select:{code:true,name:true,sequence:true,allowRepeat:true,required:true,anchor:true,targetDayOffset:true,
   requirements:{where:s,select:{kind:true,required:true,code:true,config:true}}}});
 const pair=featureVisits(plans),setup=getFeatureSetup(plans);
 const issues=setup===null?[]:pair.fixedPair&&validSetupDraft(setup)?
  await checkFeatureSetup(tx,s,{visitPlans:plans,status:'executing'}):['pair_setup'];
 return {protocolVersionId,...pair,setup,...featureAssignment(setup,ctx.user,issues)};
}

export async function availableSubjects({tx,scope:s,user,studyId,mediaScopeKey},protocolVersionId,visits){
 // Use only registrations the signed-in user is entitled to see. Additional
 // checks on the enrollment and consent run in the submission transaction.
 const rows=await tx.$queryRaw`SELECT i.subject_id,p.code,f.modality,v.status,
  f.meta->'hubTechnicalQuality' AS quality FROM rh_ai.session_media_ingests i
 JOIN public.subject_visit v ON v.id=i.visit_id AND v."tenantId"=i.tenant_id AND v."subjectId"=i.subject_id
  AND v."protocolVersionId"=i.protocol_id AND v."studyGroupId"=i.study_group_id
  AND v."researchProjectId"=i.research_project_id AND v."acceptanceFixture"=false
 JOIN public.visit_plan p ON p.id=v."visitPlanId" AND p."tenantId"=v."tenantId" AND p."protocolVersionId"=v."protocolVersionId"
  AND p."studyGroupId"=v."studyGroupId" AND p."researchProjectId"=v."researchProjectId"
 JOIN public.modality_file f ON f.id=i.modality_file_id AND f."tenantId"=i.tenant_id
  AND f."subjectVisitId"=v.id AND f."subjectId"=i.subject_id AND f."createdBy"=i.account_id
  AND f."deletedAt" IS NULL AND f.kind='raw' AND f.modality IN ('tongue','audio','eeg')
 WHERE i.tenant_id=${s.tenantId} AND i.account_id=${user.accountId} AND i.study_id=${studyId}
 AND i.study_group_id=${s.studyGroupId} AND i.research_project_id=${s.researchProjectId}
 AND i.protocol_id=${protocolVersionId} AND i.scope_key=${mediaScopeKey} AND i.state='committed'`;
 const people=await tx.subject.findMany({where:{...s,acceptanceFixture:false,deletedAt:null,id:{in:rows.map(r=>r.subject_id)}},
  select:{id:true,subjectId:true},orderBy:{subjectId:'asc'}});
 const slots=new Map();
 for(const {subject_id,code,modality,status,quality} of rows){
  if(status!=='completed'||!quality?.values||quality.state!=='measured'||quality.version!==qualityVersion||alert(quality.values)||
    visits&&!visits.some(v=>v.code===code))continue;
  const list=slots.get(subject_id)??[];
  list.push({code,modality});
  slots.set(subject_id,list);
 }
 return people.map(p=>({id:p.id,code:p.subjectId,slots:slots.get(p.id)??[]}));
}

async function visitRoster(ctx,protocolVersionId,definition){
 const {tx,user,scope:s,core}=ctx;
 const {lockBinding,capture,readVisit}=core.featureAuthority;
 const ids=[...definition.subjectIds].sort();
 const locked=await tx.$queryRaw`SELECT id,"subjectId" AS code FROM public.subject WHERE "tenantId"=${s.tenantId} AND "studyGroupId"=${s.studyGroupId}
  AND "researchProjectId"=${s.researchProjectId} AND id=ANY(${ids}::text[]) AND "deletedAt" IS NULL AND "acceptanceFixture"=false ORDER BY id FOR UPDATE`;
 guard(locked.length===ids.length&&locked.every(p=>p.code)&&new Set(locked.map(p=>p.code)).size===ids.length);
 const rows=new Map();
 for(const subjectId of ids){
  const [e,other]=await tx.studyEnrollment.findMany({where:{...s,subjectId,protocolVersionId,acceptanceFixture:false},take:2});
  if(!e||other)stale();
  const visits=[];
  await capture(tx,s,e);
  for(const code of definition.visits){
   const [v,duplicate]=await tx.subjectVisit.findMany({where:{...s,protocolVersionId,subjectId,enrollmentId:e.id,
     acceptanceFixture:false,visitPlan:{is:{...s,protocolVersionId,code}}},take:2});
   if(duplicate)stale();
   if(!v)continue;
   await lockBinding(tx,s,{subjectId,enrollmentId:e.id,subjectVisitId:v.id,expectedEnrollment:e,requireCurrentConsent:true});
   if(v.status!=='completed')continue;
   const actual=await readVisit(tx,user,s,v.id);
   guard(actual.id===v.id&&actual.status==='completed'&&actual.enrollmentId===e.id&&actual.subject?.id===subjectId&&
    actual.protocolVersionId===protocolVersionId&&actual.visitPlan?.code===code&&actual.scheduleState==='scheduled'&&
    actual.completionIntegrity==='current'&&actual.version===v.version);
   visits.push({id:v.id,version:v.version,code,status:'completed',completionIntegrity:'current'});
  }
  rows.set(subjectId,{subjectId,code:locked.find(p=>p.id===subjectId).code,enrollmentId:e.id,visits});
 }
 return definition.subjectIds.map(id=>rows.get(id));
}

const alert=values=>Boolean(values.nonFinite||values.constantChannels||values.uniform||values.fullScale||values.peak===0);
async function resolveSource(ctx,person,visit,protocolVersionId,modality){
 const {tx,user,scope:s,studyId,readFeatureSource}=ctx;
 const {subjectId,enrollmentId}=person,visitId=visit.id;
 const target={studyId,studyGroupId:s.studyGroupId,executionProjectId:s.researchProjectId};
 const {row,item,media,auditId}=await readFeatureSource(tx,user,target,{subjectId,visitId,visitCode:visit.code,enrollmentId,protocolVersionId,modality});
 await setContext(tx,user,s.studyGroupId,s.researchProjectId);
 const q=item.quality;
 guard(item.state==='committed'&&item.subject.id===subjectId&&item.visit?.id===visitId&&item.study.id===studyId&&
  q?.state==='measured'&&q.version===qualityVersion&&row.account_id===user.accountId&&item.id===row.id&&
  item.source.sha256===row.source_sha256&&row.source_sha256===media.source_sha256);
 const values=qualityValues(modality,q.values,media.inspection);
 if(!values)stale();
 const allowed=['width','height','sampleRateHz','bitsPerSample','channels','epochCount','samplesPerEpoch'];
 const acquisition=Object.fromEntries(allowed.filter(k=>Number.isFinite(media.inspection[k])).map(k=>[k,media.inspection[k]]));
 const ref={modality,registrationId:row.id,fileId:row.modality_file_id,sha256:row.source_sha256,auditId,
  qualityHash:requestHash(q),sourceVersion:media.version,extension:media.extension,byteSize:Number(media.byte_size),
  acquisition,inspectionHash:requestHash(media.inspection),qualityStatus:alert(values)?'alert':'passed'};
 return {ref,key:media.storage_key};
}

// Administrators review the submitted study-scoped material. They never
// impersonate its uploader or receive the storage key or private chat.
async function checkStudyCopies(ctx,plan){
 const {tx,scope:s}=ctx;
 const visitIds=plan.roster.flatMap(p=>p.visits.map(v=>v.id));
 // An upload in a previously empty slot also invalidates this roster.
 const files=await tx.$queryRaw`SELECT id,meta,status,"subjectId","subjectVisitId",modality
  FROM public.modality_file WHERE "tenantId"=${s.tenantId} AND "createdBy"=${plan.ownerId}
    AND "subjectVisitId"=ANY(${visitIds}::text[]) AND "deletedAt" IS NULL AND kind='raw'
    AND modality IN ('tongue','audio','eeg') AND meta #>> '{hubMediaIngest,id}' IS NOT NULL
  ORDER BY id LIMIT ${plan.inventory.length+1} FOR SHARE`;
 guard(files.length===plan.inventory.length);
 const byId=new Map(files.map(x=>[x.id,x]));
 const audits=await tx.auditLog.findMany({where:{...s,accountId:plan.ownerId,action:'hub_media_ingest_quality_recorded',
  id:{in:plan.inventory.map(item=>item.auditId)}},select:{id:true,target:true,meta:true}});
 const qualityAudits=new Map(audits.map(a=>[a.id,a]));
 for(const item of plan.inventory){
  const person=plan.roster[item.row-1],visit=person.visits.find(v=>v.code===item.code);
  const file=byId.get(item.fileId),audit=qualityAudits.get(item.auditId);
  guard(file?.subjectId===person.subjectId&&file.subjectVisitId===visit.id&&file.modality===item.modality&&
    audit?.target===item.registrationId&&audit.meta?.studyId===ctx.studyId);
  const q=file?.meta?.hubTechnicalQuality;
  guard(file?.status==='needs_review'&&file.meta?.hubMediaIngest?.id===item.registrationId&&file.meta?.sha256===item.sha256&&
   file.meta?.storageVerifiedSha256===item.sha256&&q?.auditId===item.auditId&&q.state==='measured'&&
   q.registration===item.registrationId&&q.sourceSha256===item.sha256&&
   requestHash({version:q.version,at:q.at,state:q.state,values:q.values})===item.qualityHash);
 }
}

export async function collectFeatureSources(ctx,input,previous,action){
 const {tx,user,scope:s,core,studyId,mediaScopeKey}=ctx;
 const {definition,protocolVersionId}=input;
 await core.featureAuthority.lockScope(tx,s,[protocolVersionId]);
 const protocol=await currentProtocol(ctx,protocolVersionId);
 const {visits}=protocol;
 const binding=featureBinding(protocol,previous?.ownerId??user?.accountId,definition.variables,action);
 const [a,b]=definition.visits.map(code=>visits.find(v=>v.code===code));
 if(!a||!b||a.sequence>=b.sequence)unavailable();
 const roster=await visitRoster(ctx,protocolVersionId,definition);
 const use=await core.featureAuthority.usage(tx,user,s,studyId,{protocolVersionId,subjectIds:definition.subjectIds,purposeKey:'synthetic-research-only'});
 const base={protocolVersionId,definition,roster,use,...binding};
 if(previous)guard(requestHash(base)===previous.basisHash);
 if(previous&&previous.ownerId!==user.accountId){
  if(!ctx.admin)deny();
  await checkStudyCopies(ctx,previous);
  requireFeaturePair({inventory:previous.inventory,definition});
  return;
 }
 const keys=new Map(),inventory=[];
 const ids=roster.flatMap(p=>p.visits.map(v=>v.id));
 const refs=await tx.$queryRaw`SELECT i.id,i.visit_id,f.modality FROM rh_ai.session_media_ingests i JOIN public.modality_file f
  ON f.id=i.modality_file_id AND f."tenantId"=i.tenant_id AND f."deletedAt" IS NULL AND f.kind='raw'
  WHERE i.tenant_id=${s.tenantId} AND i.account_id=${user.accountId} AND i.study_id=${studyId}
    AND i.study_group_id=${s.studyGroupId} AND i.research_project_id=${s.researchProjectId}
    AND i.scope_key=${mediaScopeKey} AND i.visit_id=ANY(${ids}::text[]) AND i.state='committed'
    AND f.modality IN ('tongue','audio','eeg') ORDER BY i.id FOR SHARE OF i,f`;
 const seen=new Set();
 for(const [index,person] of roster.entries()){
  for(const visit of person.visits){
   for(const modality of modalities){
    const matches=refs.filter(r=>r.visit_id===visit.id&&r.modality===modality);
    if(!matches.length)continue;
    if(matches.length!==1)throw researchError(409,'FEATURE_DUPLICATE','同一访视存在多份同类原件，请先核对归档。');
    const {ref,key}=await resolveSource(ctx,person,visit,protocolVersionId,modality);
    if(ref.registrationId!==matches[0].id||seen.has(ref.sha256))stale();
    seen.add(ref.sha256);
    keys.set(ref.registrationId,key);
    inventory.push({row:index+1,code:visit.code,...ref});
   }
  }
 }
 if(previous&&requestHash(inventory)!==requestHash(previous.inventory))stale();
 if(!inventory.length||!inventory.some(i=>i.code===a.code)||!inventory.some(i=>i.code===b.code))
  throw researchError(409,'FEATURE_NO_MATERIAL','请先在所选两次访视完成原件归档、技术质控及访视核对。');
 requireFeaturePair({inventory,definition});
 const included=roster.map((p,i)=>({...p,visits:p.visits.map(v=>({...v,sources:inventory.filter(x=>x.row===i+1&&x.code===v.code)}))}));
 await assertFeatureInventory(tx,user,s,studyId,protocolVersionId,included,mediaScopeKey);
 return {frozen:{...base,basisHash:requestHash(base),inventory},keys};
}
