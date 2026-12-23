import {subjectPermissionsInTx} from '../research-execution/subjects.mjs';
import {fixedVisitScaleIds} from '../research-execution/visit-instruments.mjs';
import {allowedModes} from '../research-capture/forms.mjs';
import {HAMD17_SIMULATION_ALGORITHM} from '../research-capture/hamd17-simulation-policy.mjs';
import {hasSimulationPolicy} from '../research-simulation/policy.mjs';

const noProtocol=status=>({status,version:null,simulationOnly:false,forms:[],visits:[]});
const noSamples=(status,registered=null)=>({status,registered,eligible:null});
const modalities=new Set(['eeg','tongue','voice','video','fnirs','fmri']);
const anchors=new Set(['enrollment','randomization','first_intervention','intervention_start','previous_visit','custom_event']);
const denied=e=>[403,404].includes(e.status??e.getStatus?.());

// The caller holds the tenant authorization lock. Resolve the exact execution project;
// a group-wide default, draft or another accessible study is never a substitute.
export async function resolveAgentStudy(tx,user,studies){
 if(!user?.accountId||!user.tenantId||!user.studyGroupId||!user.researchProjectId||!Number.isInteger(user.authVersion))return null;
 const actor=await tx.account.findFirst({
  where:{id:user.accountId,tenantId:user.tenantId,status:'active',tenant:{status:'active'},authVersion:user.authVersion},
  select:{role:true,isTenantAdmin:true},
 });
 if(!actor||!['tenant_admin','researcher'].includes(actor.role)||actor.isTenantAdmin!==(actor.role==='tenant_admin'))return null;
 const bindings=await tx.$queryRaw`SELECT id FROM rh_research.study_binding
  WHERE tenant_id=${user.tenantId} AND study_group_id=${user.studyGroupId} AND execution_project_id=${user.researchProjectId}`;
 if(bindings.length!==1)return null;
 const principal={...user,...actor};
 let ctx;
 try{ctx=await studies.resolveResearchStudyInTransaction(tx,principal,bindings[0].id,'read');}
 catch(e){if(denied(e))return null;throw e;}
 if(ctx?.capabilities?.canRead!==true||ctx.studyId!==bindings[0].id||ctx.tenantId!==user.tenantId||
  ctx.studyGroupId!==user.studyGroupId||ctx.executionProjectId!==user.researchProjectId)return null;
 return {principal,ctx};
}

async function currentProtocol(tx,s){
 const select={
  id:true,status:true,versionNumber:true,approvedBy:true,lockedAt:true,approvedPolicyVersionId:true,approvedPolicyHash:true,
  primaryOutcomes:true,secondaryOutcomes:true,
  visitPlans:{where:s,orderBy:[{sequence:'asc'},{id:'asc'}],select:{
   code:true,sequence:true,anchor:true,targetDayOffset:true,windowBeforeDays:true,windowAfterDays:true,required:true,
   requirements:{where:s,orderBy:{id:'asc'},select:{kind:true,code:true,required:true,config:true}},
  }},
 };
 const live=await tx.studyProtocolVersion.findMany({where:{...s,status:'executing',acceptanceFixture:false},select,take:2});
 if(live.length>1)return {status:'unavailable'};
 if(live.length)return live[0];
 return tx.studyProtocolVersion.findFirst({where:{...s,status:'approved',acceptanceFixture:false},select,orderBy:{versionNumber:'desc'}});
}

async function approvedPolicy(tx,s,p,load){
 if(!p.approvedBy||!p.lockedAt||!p.approvedPolicyVersionId||!p.approvedPolicyHash)return null;
 const policy=await tx.studyExecutionPolicyVersion.findFirst({where:{...s,id:p.approvedPolicyVersionId,protocolVersionId:p.id,status:'approved'}});
 if(!policy||policy.reviewedBy!==p.approvedBy||policy.contentHash!==p.approvedPolicyHash)return null;
 const hash=load('study-operations/execution-policy-gate','policyContentHash');
 const issues=load('study-operations/execution-policy-gate','executionPolicyIssues');
 if(hash(policy.sections)!==policy.contentHash||issues({...policy,reviewedAt:policy.reviewedAt?.toISOString()}).length)return null;
 return policy;
}

async function collectRequirements(tx,s,p,policy,load){
 // Use the release gate for frozen references, including published scoring rules and form schemas.
 const check=load('study-operations/protocol-fixed-references','checkProtocolFixedReferences');
 if(!(await check(tx,s,p)).ready)return null;
 const required=p.visitPlans.flatMap(v=>v.requirements);
 const refs=(kind,key)=>[...new Set(required.filter(q=>q.kind===kind).map(q=>q.config?.[key]))];
 const formIds=refs('form_response','formVersionId'),scaleIds=refs('scale','scaleVersionId');
 const forms=formIds.length?await tx.formVersion.findMany({
  where:{...s,id:{in:formIds},status:{in:['published','locked']},lockedAt:{not:null},template:{...s,status:'active'}},
  select:{id:true,templateId:true,status:true,lockedAt:true,versionNumber:true,schema:true,scoring:true,template:{select:{name:true,key:true}}},
 }):[];
 const tenant={OR:[{tenantId:s.tenantId},{tenantId:null}]};
 const scales=scaleIds.length?await tx.scaleVersion.findMany({
  where:{...tenant,id:{in:scaleIds},status:'published',publishedAt:{not:null},definition:tenant},
  select:{id:true,versionNumber:true,accessLevel:true,licenseStatus:true,itemTextComplete:true,definition:{select:{name:true}}},
 }):[];
 const formMap=new Map(forms.map(f=>[f.id,f])),scaleMap=new Map(scales.map(f=>[f.id,f]));
 if(formIds.some(id=>!formMap.has(id))||scaleIds.some(id=>!scaleMap.has(id)))return null;
 if(scales.some(f=>f.accessLevel==='C'&&(f.licenseStatus!=='licensed'||!f.itemTextComplete)))return null;
 // A fixed electronic scale still uses form_response for capture and visit indexes.
 const embeddedScaleIds=fixedVisitScaleIds(s,forms);
 if(!embeddedScaleIds)return null;
 const instruments=[
  ...scaleIds.map(id=>{const f=scaleMap.get(id);return {kind:'scale',name:f.definition.name,version:f.versionNumber,simulationOnly:false};}),
  ...formIds.map(id=>{const f=formMap.get(id);return {kind:embeddedScaleIds.has(id)?'scale':'form_response',name:f.template.name,version:f.versionNumber,simulationOnly:f.scoring?.algorithm===HAMD17_SIMULATION_ALGORITHM};}),
 ];
 // These positions refer only to this projection's approved instruments.
 // Names can collide across versions, and source IDs must never leave the server.
 const positions=new Map([...scaleIds.map((id,i)=>['scale:'+id,i]),...formIds.map((id,i)=>['form_response:'+id,i+scaleIds.length])]);
 const visits=[];
 for(const v of p.visitPlans){
  let requiredForms=0;
  const modes=new Set(),files=[],instrumentsAtVisit=new Set();
  for(const q of v.requirements){
   if(q.kind==='modality_file'){
    const kind=q.config?.modality;
    files.push({kind:modalities.has(kind)?kind:'other',required:q.required,simulationOnly:q.config?.sourceKind==='synthetic_preprocessed_features'});
   }
   if(q.kind==='scale'||q.kind==='form_response'){
    requiredForms+=Number(q.required);
    const index=positions.get(q.kind+':'+(q.kind==='scale'?q.config.scaleVersionId:q.config.formVersionId));
    if(index===undefined)return null;
    instrumentsAtVisit.add(index);
   }
   if(q.kind!=='form_response')continue;
   const enabled=q.config.allowedCaptureModes??['researcher'],allowed=allowedModes(formMap.get(q.config.formVersionId).scoring,formMap.get(q.config.formVersionId).schema);
   if(!Array.isArray(enabled)||!enabled.length||enabled.some(mode=>!allowed.includes(mode)))return null;
   for(const mode of enabled)modes.add(mode);
  }
  visits.push({order:v.sequence,anchor:anchors.has(v.anchor)?v.anchor:null,day:v.targetDayOffset,windowBefore:v.windowBeforeDays,
   windowAfter:v.windowAfterDays,required:v.required,requiredForms,formIndexes:[...instrumentsAtVisit],modes:[...modes],modalities:files});
 }
 const simulationOnly=hasSimulationPolicy(policy.sections)||instruments.some(f=>f.simulationOnly)||visits.some(v=>v.modalities.some(m=>m.simulationOnly));
 return {status:p.status,version:p.versionNumber,simulationOnly,forms:instruments,visits};
}

// Only active enrollments on this version can contribute. Check the latest decisions
// with the same gate as capture. Never return subjects, signatures, evidence or event text.
async function eligibleParticipants(tx,s,p,policy,load){
 const rows=await tx.$queryRaw`
  WITH decisions AS (
   SELECT DISTINCT ON (en.id, ev.kind) en.id, ev.kind, ev.decision, ev.method, ev."textVersion", ev.scope,
    CASE WHEN ev.evidence ~ '[^[:space:]]' THEN 'present' END AS evidence,
    CASE WHEN ev.signer ~ '[^[:space:]]' THEN 'present' END AS signer,
    ev."policyHash" = ${policy.contentHash} AND ev."effectiveAt" <= NOW() AS valid
   FROM public.study_enrollment en
   JOIN public.subject sub ON sub.id=en."subjectId" AND sub."tenantId"=en."tenantId" AND sub."studyGroupId"=en."studyGroupId"
    AND sub."researchProjectId"=en."researchProjectId" AND sub."deletedAt" IS NULL AND NOT sub."acceptanceFixture"
   JOIN public.study_participation_event ev ON ev."subjectId"=sub.id AND ev."tenantId"=en."tenantId"
    AND ev."studyGroupId"=en."studyGroupId" AND ev."researchProjectId"=en."researchProjectId"
    AND ev."protocolVersionId"=en."protocolVersionId" AND ev."policyVersionId"=${policy.id}
   WHERE en."tenantId"=${s.tenantId} AND en."studyGroupId"=${s.studyGroupId} AND en."researchProjectId"=${s.researchProjectId}
    AND en."protocolVersionId"=${p.id} AND NOT en."acceptanceFixture" AND en."withdrawnAt" IS NULL AND en."enrolledAt" <= NOW()
    AND en.status IN ('enrolled','grouped','in_progress')
   ORDER BY en.id, ev.kind, ev.sequence DESC
  )
  SELECT jsonb_agg(to_jsonb(d) - 'id') AS decisions FROM decisions d GROUP BY d.id`;
 const evaluate=load('study-operations/participation-events','evaluateParticipation');
 // Approved exemptions may support the underlying workflow but do not prove explicit consent for this count.
 return rows.filter(({decisions})=>decisions.every(e=>e.valid&&e.kind!=='exit'&&e.decision!=='not_applicable')&&evaluate(policy,decisions).length===0).length;
}

export async function readAgentConditions(tx,user,{studies,load}){
 const access=await resolveAgentStudy(tx,user,studies);
 if(!access)return null;
 const {ctx,principal}=access;
 const s={tenantId:ctx.tenantId,studyGroupId:ctx.studyGroupId,researchProjectId:ctx.executionProjectId};
 let permissions;
 try{permissions=await subjectPermissionsInTx(tx,principal,ctx);}
 catch(e){if(denied(e))return {samples:noSamples('restricted'),protocol:noProtocol('restricted')};throw e;}
 const registered=permissions.canRead?await tx.subject.count({where:{...s,deletedAt:null,acceptanceFixture:false}}):null;
 const samples=noSamples(permissions.canRead&&permissions.canExecute?'unavailable':'restricted',registered);
 if(ctx.workflowCapabilities?.canReadVisits!==true)return {samples:noSamples('restricted',registered),protocol:noProtocol('restricted')};
 const p=await currentProtocol(tx,s);
 if(!p)return {samples,protocol:noProtocol('none')};
 const policy=await approvedPolicy(tx,s,p,load);
 const protocol=policy&&await collectRequirements(tx,s,p,policy,load);
 if(!protocol)return {samples,protocol:noProtocol('unavailable')};
 if(p.status!=='executing'||!permissions.canRead||!permissions.canExecute)return {samples,protocol};
 const eligible=await eligibleParticipants(tx,s,p,policy,load);
 return {samples:eligible<=registered?{status:'verified',registered,eligible}:samples,protocol};
}
