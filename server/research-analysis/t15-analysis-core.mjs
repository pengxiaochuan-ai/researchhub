import {sourceField} from './t15-source-field.mjs';
import {isScoreVariable,validVariableSource} from '../../src/analysis-score.js';
import {isRawPlan,validRawSelection,rawVersions} from '../../src/raw-technical-analysis.js';
import {projectTechnical} from './raw-technical-projection.mjs';
import {syntheticUse} from '../../src/analysis-readiness.js';
import {analysisBaseline,hasForm,validPairSelection} from '../../src/paired-analysis.js';
import {verifyPairedVisits,pairedProjection} from './paired-projection.mjs';
import {revisionReader,revisionTransaction} from '../research-capture/revision-time.mjs';
import {researchError,only} from '../research-studies/contract.mjs';
import {createT15FormalProjectionReader} from './t15-formal-projection.mjs';
const fail=code=>{throw researchError(409,code,code==='ANALYSIS_USE_POLICY_UNAVAILABLE'
 ?'当前方案未满足合成分析的使用条件。请由方案负责人核对已批准的数据用途、适用范围和盲法设置。'
 :'分析计划、来源或使用条件已变化，请重新核对。');};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
// Earlier approved policies used the human-readable scope. Match the entire field,
// never a study name, subject code, partial phrase or a client-provided label.
export function assertT15SyntheticUsePolicy(sections,{requireExplicitScope=false}={}){
 if(requireExplicitScope&&sections?.dataUse?.status!=='configured')fail('ANALYSIS_USE_POLICY_UNAVAILABLE');
 if(['ethics','screening','researchConsent','dataUse','withdrawal'].some(k=>!['configured','not_applicable'].includes(sections?.[k]?.status))||sections?.blinding?.status!=='not_applicable'||sections.dataUse.status==='configured'&&!syntheticUse(sections.dataUse.rules?.scope))fail('ANALYSIS_USE_POLICY_UNAVAILABLE');
}
export function validateT15Plan(value,{submitting=false}={}){
 const raw=isRawPlan(value);
 only(value,[...(raw?['sourceKind',...(submitting?[]:['rawSourceHash'])]:[]),'schemaVersion','dataClassification','purposeKey','method','statisticalUnit','protocolVersionId','visitCode','pairedVisitCode','subjectIds','variables','sapVersion','variableMapVersion','reason']);
 if(value.schemaVersion!=='t15-synthetic-plan-v1'||value.dataClassification!=='synthetic'||value.purposeKey!=='synthetic-research-only'||value.method!=='descriptive'||value.statisticalUnit!=='subject'||value.visitCode!=='BASELINE'||!['protocolVersionId','sapVersion','variableMapVersion'].every(k=>id(value[k]))||!Array.isArray(value.subjectIds)||(raw?value.subjectIds.length<1||value.subjectIds.length>3:value.subjectIds.length!==3)||new Set(value.subjectIds).size!==value.subjectIds.length||value.subjectIds.some(x=>!id(x))||typeof value.reason!=='string'||!value.reason.trim()||value.reason.length>5000||!Array.isArray(value.variables)||!value.variables.length||value.variables.length>30)fail('ANALYSIS_PLAN_INVALID');
 if(raw){
  if(!validRawSelection(value)||!submitting&&!(typeof value.rawSourceHash==='string'&&/^[a-f0-9]{64}$/.test(value.rawSourceHash)))fail('ANALYSIS_PLAN_INVALID');
  return JSON.parse(JSON.stringify(value));
 }
 if(value.sapVersion===rawVersions.sapVersion||value.variableMapVersion===rawVersions.variableMapVersion)fail('ANALYSIS_PLAN_INVALID');
 const keys=new Set();for(const v of value.variables){only(v,['key','formVersionId','fieldKey','valueType','unit','source']);if(!validVariableSource(v)||!id(v.key)||v.key==='__proto__'||keys.has(v.key)||!id(v.formVersionId)||typeof v.fieldKey!=='string'||!v.fieldKey||!['number','integer','boolean','text','select'].includes(v.valueType)||(v.unit!==null&&(typeof v.unit!=='string'||!v.unit.trim())))fail('ANALYSIS_PLAN_INVALID');keys.add(v.key);}
 if(!validPairSelection(value))fail('ANALYSIS_PLAN_INVALID');
 return JSON.parse(JSON.stringify(value));
}
/** Actual existing TS core functions, never caller-supplied response values or a mock permission default. */
export function createT15AnalysisCore({load,syntheticStudyIds,requireApprovedSyntheticScope=false,readTechnicalSource}){
 if(typeof load!=='function'||(requireApprovedSyntheticScope===true?syntheticStudyIds!==undefined:!Array.isArray(syntheticStudyIds)||!syntheticStudyIds.length||syntheticStudyIds.some(x=>!id(x))))throw Error('T15_SYNTHETIC_SCOPE_REQUIRED');
 const get=(file,name)=>load('study-operations/'+file,name),lockAuthorization=load('common/worker-publication','lockAuthorizationMutation');
 const auth=get('formal-response-authority','authorizeFormalResponse'),lockScope=get('protocol-migration-lock','lockCaptureScope'),lockBinding=get('protocol-migration-lock','lockCaptureBinding'),capture=get('participation-capture','assertParticipationCapture');
 const readResponse=get('formal-response-query','readFormalResponseInTransaction'),readRevision=revisionReader(load,'readFormalResponseRevisionInTransaction'),readVisit=get('formal-response-visits','readFormalVisitInTransaction'),normalizeSchema=get('study-forms-policy','normalizeFormSchema');
 const canonicalManifestHash=load('research-methods/data-quality-release-policy','canonicalManifestHash'),createGateEvaluation=load('research-methods/data-quality-release-policy','createGateEvaluation'),releaseGate=load('research-methods/data-quality-release-policy','releaseGate'),assertQualityReleased=load('research-methods/data-quality-release-policy','assertQualityReleased');
 async function authorize(tx,user,s,studyId,admin=false){
  if(syntheticStudyIds&&!syntheticStudyIds.includes(studyId))fail('ANALYSIS_SYNTHETIC_SCOPE_REQUIRED');
  await lockAuthorization(tx,s.tenantId);const current=await auth(tx,user,s.studyGroupId,s.researchProjectId,'read');
  if(current.role==='tenant_admin'&&current.isTenantAdmin)return current;
  if(admin)throw researchError(403,'ANALYSIS_ADMIN_REQUIRED','当前合成计划须由租户管理员提交和复核。');
  const member=await tx.studyGroupMembership.findFirst({where:{tenantId:s.tenantId,studyGroupId:s.studyGroupId,accountId:user.accountId,status:'active'},include:{role:true}});
  if(!Array.isArray(member?.role?.buttonPermissions)||!member.role.buttonPermissions.includes('data.analyze'))throw researchError(403,'ANALYSIS_FORBIDDEN','当前账号无分析权限。');return current;
 }
 async function lockPlanSources(tx,user,s,studyId,definition,submitting){
  await authorize(tx,user,s,studyId);await lockScope(tx,s,[definition.protocolVersionId]);
  if(requireApprovedSyntheticScope)await approvedPolicy(tx,s,definition);
  const ids=[...definition.subjectIds].sort();const subjects=await tx.$queryRaw`SELECT id FROM public.subject WHERE "tenantId"=${s.tenantId} AND "studyGroupId"=${s.studyGroupId} AND "researchProjectId"=${s.researchProjectId} AND id=ANY(${ids}::text[]) AND "deletedAt" IS NULL AND "acceptanceFixture"=false ORDER BY id FOR UPDATE`;
  if(subjects.length!==ids.length)fail('ANALYSIS_SUBJECT_UNAVAILABLE');
  const visitCodes=[definition.visitCode];
  let baseline;
  if(definition.pairedVisitCode){
   await verifyPairedVisits(tx,s,definition);
   visitCodes.push(definition.pairedVisitCode);
  }else if(submitting||definition.variables.some(isScoreVariable)){
   // Existing single-visit snapshots still replay under their original unique-visit rule.
   baseline=analysisBaseline(await tx.visitPlan.findMany({
    where:{...s,protocolVersionId:definition.protocolVersionId,code:definition.visitCode},
    select:{id:true,code:true,allowRepeat:true,requirements:!isRawPlan(definition)},take:2
   }));
   if(!baseline)throw researchError(409,'ANALYSIS_BASELINE_UNAVAILABLE','请由方案负责人在执行准备中指定唯一、不可重复的基线访视。');
   if(!isRawPlan(definition)&&definition.variables.some(v=>!hasForm(baseline,v.formVersionId)))
    throw researchError(409,'ANALYSIS_FIELD_MAPPING_INVALID','所选表单版本未绑定至该方案的基线访视，请重新选择分析字段。');
  }
  const observations=[];
  for(const subjectId of ids){
   const es=await tx.studyEnrollment.findMany({where:{...s,subjectId,protocolVersionId:definition.protocolVersionId,acceptanceFixture:false},take:2});if(es.length!==1)fail('ANALYSIS_ENROLLMENT_UNAVAILABLE');
   const e=es[0];
   for(const visitCode of visitCodes){
    const visits=await tx.subjectVisit.findMany({where:{...s,subjectId,enrollmentId:e.id,protocolVersionId:e.protocolVersionId,acceptanceFixture:false,...(baseline?{visitPlanId:baseline.id}:{}),visitPlan:{is:{...s,protocolVersionId:e.protocolVersionId,code:visitCode}}},take:2});if(visits.length!==1)fail('ANALYSIS_VISIT_UNAVAILABLE');
    await lockBinding(tx,s,{subjectId,enrollmentId:e.id,subjectVisitId:visits[0].id,expectedEnrollment:e,requireCurrentConsent:true});await capture(tx,s,e);
    if(definition.pairedVisitCode&&(visits[0].scheduleState!=='scheduled'||visits[0].status!=='completed'))fail('ANALYSIS_PAIR_INVALID');
    observations.push({subjectId,enrollmentId:e.id,visitId:visits[0].id,visitCode,sources:[]});
   }
  }return observations;
 }
 async function approvedPolicy(tx,s,definition){
  const protocol=await tx.studyProtocolVersion.findFirst({where:{...s,id:definition.protocolVersionId,acceptanceFixture:false,status:{in:['executing','superseded']}}});
  const policy=protocol?.approvedPolicyVersionId?await tx.studyExecutionPolicyVersion.findFirst({where:{...s,id:protocol.approvedPolicyVersionId,protocolVersionId:protocol.id,status:'approved'}}):null;
  if(!policy||policy.contentHash!==protocol.approvedPolicyHash)fail('ANALYSIS_USE_POLICY_UNAVAILABLE');
  assertT15SyntheticUsePolicy(policy.sections,{requireExplicitScope:requireApprovedSyntheticScope});
  if(requireApprovedSyntheticScope){
   const hash=get('execution-policy-gate','policyContentHash'),issues=get('execution-policy-gate','executionPolicyIssues');
   if(hash(policy.sections)!==policy.contentHash||issues({...policy,reviewedAt:policy.reviewedAt?.toISOString()??null}).length)fail('ANALYSIS_USE_POLICY_UNAVAILABLE');
  }
  return {protocol,policy};
 }
 async function usage(tx,user,s,studyId,definition){
  await authorize(tx,user,s,studyId);
  const {protocol,policy}=await approvedPolicy(tx,s,definition);
  const events=await tx.$queryRaw`SELECT id,"subjectId","enrollmentId",sequence,kind,decision,"policyVersionId","effectiveAt" FROM public.study_participation_event WHERE "tenantId"=${s.tenantId} AND "studyGroupId"=${s.studyGroupId} AND "researchProjectId"=${s.researchProjectId} AND "protocolVersionId"=${protocol.id} AND "subjectId"=ANY(${definition.subjectIds}::text[]) ORDER BY "subjectId",sequence`;
  return {decision:'allowed',executionPolicyVersionId:policy.id,consentViewHash:canonicalManifestHash({policyHash:policy.contentHash,events:events.map(e=>({...e,effectiveAt:new Date(e.effectiveAt).toISOString()})),purposeKey:definition.purposeKey}),blindingViewHash:canonicalManifestHash({policyHash:policy.contentHash,blinding:policy.sections.blinding})};
 }
 async function validateSources(tx,user,s,studyId,definition,{submitting=false}={}){
  validateT15Plan(definition,{submitting});
  const observations=await lockPlanSources(tx,user,s,studyId,definition,submitting);
  const use=await usage(tx,user,s,studyId,definition);
  if(isRawPlan(definition))return projectTechnical({tx,user,scope:s,studyId,definition,observations,use,readVisit,readTechnicalSource,hash:canonicalManifestHash});
  for(const formId of [...new Set(definition.variables.map(v=>v.formVersionId))]){const form=await tx.formVersion.findFirst({where:{...s,id:formId,status:{in:['published','locked']}}});if(!form)fail('ANALYSIS_FORM_UNAVAILABLE');const fields=normalizeSchema(form.schema).fields;for(const v of definition.variables.filter(v=>v.formVersionId===formId))if(!sourceField(v,form,fields))fail('ANALYSIS_FIELD_MAPPING_INVALID');}
  return observations;
 }
 async function project(tx,user,s,studyId,plan,review,phase='snapshot',{readPair}={}){
  const definition=validateT15Plan(plan.definition);if(canonicalManifestHash(definition)!==plan.content_hash||review?.decision!=='approved')fail('ANALYSIS_PLAN_NOT_APPROVED');
  const observations=await validateSources(tx,user,s,studyId,definition);
  const dataset=isRawPlan(definition)?observations:await projectForms(tx,user,s,studyId,definition,observations,phase,readPair);
  const visitIds=(isRawPlan(definition)?dataset.rows:observations).map(o=>o.visitId),parents={...s,acceptanceFixture:false,OR:[{subjectVisitId:{in:visitIds}},{subjectVisitId:null,subjectId:{in:definition.subjectIds}},{subjectVisitId:null,subjectId:null}]};
  const [queries,deviations]=await Promise.all([tx.dataQuery.findMany({where:parents,select:{id:true,status:true,updatedAt:true},orderBy:{id:'asc'}}),tx.protocolDeviation.findMany({where:parents,select:{id:true,status:true,updatedAt:true},orderBy:{id:'asc'}})]);
  const quality={rulesetVersion:'t15-structural-v1',queries:queries.map(q=>({...q,updatedAt:q.updatedAt.toISOString()})),deviations:deviations.map(q=>({...q,updatedAt:q.updatedAt.toISOString()}))};
  const manifest={...dataset,analysisPlan:{id:plan.id,contentHash:plan.content_hash,reviewId:review.id,reviewSequence:review.sequence},quality};
  const blockers=[...queries.map(q=>({...q,kind:'query'})),...deviations.map(q=>({...q,kind:'deviation'}))].filter(q=>q.status!=='closed').map(q=>q.kind+':'+q.id);
  return {manifest,manifestHash:canonicalManifestHash(manifest),evaluation:createGateEvaluation({blockingCount:blockers.length,warningCount:0,findingFingerprints:blockers,isEmpty:manifest.rowCount===0})};
 }
 async function projectForms(tx,user,s,studyId,definition,observations,phase,readPair){
  // Only the overview's single projection may reuse these locked assignments.
  // The historical revision, approval, identity and digest checks still run.
  const locked=readPair?new Map():null;
  const checked=readPair&&revisionTransaction(tx,get('formal-response-history','verifyFormalRevisionEnvelope'));
  for(const row of observations)for(const formId of [...new Set(definition.variables.map(v=>v.formVersionId))]){
   const assignments=await tx.formAssignment.findMany({where:{...s,subjectId:row.subjectId,enrollmentId:row.enrollmentId,subjectVisitId:row.visitId,formVersionId:formId,acceptanceFixture:false},select:{id:true},take:2});if(assignments.length!==1)fail('ANALYSIS_SOURCE_UNAVAILABLE');
   const assignmentId=assignments[0].id;
   const pair=readPair&&await readPair(checked,user,s,assignmentId,{subjectId:row.subjectId,enrollmentId:row.enrollmentId,subjectVisitId:row.visitId,formVersionId:formId});
   if(readPair&&!pair?.fixed)fail('ANALYSIS_SOURCE_NOT_REVIEWED');
   const current=pair?pair.current:await readResponse(tx,user,s,assignmentId);
   if(!current.response.ref)fail('ANALYSIS_SOURCE_UNAVAILABLE');
   row.sources.push(current.response.ref);
   locked?.set(assignmentId,pair);
  }
  // validateSources above already owns all sorted parent locks for this entire batch.
  function source(t,u,scope,id){
   if(t!==tx||u!==user||scope!==s||!locked.has(id))fail('ANALYSIS_SOURCE_UNAVAILABLE');
   return locked.get(id);
  }
  const reader=createT15FormalProjectionReader({lockSources:async()=>{},authorizeUse:()=>usage(tx,user,s,studyId,definition),
   readResponse:locked?(...args)=>source(...args).current:readResponse,
   readRevision:locked?(...args)=>source(...args).fixed:readRevision,
   readVisit,normalizeSchema,canonicalManifestHash});
  const paired=Boolean(definition.pairedVisitCode);
  const projected=await reader.read(tx,user,s,{...definition,studyId,observations,statisticalUnit:paired?'subject_visit':definition.statisticalUnit},{phase});
  return paired?pairedProjection(projected.manifest,definition):projected.manifest;
 }
 return {authorize,validateSources,project,
  featureAuthority:{usage,approvedPolicy,lockScope,lockBinding,capture,readVisit},hash:canonicalManifestHash,releaseGate,assertQualityReleased};
}
