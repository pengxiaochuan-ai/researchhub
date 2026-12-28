import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {getSourceFormProfile} from '../research-capture/source-profiles.mjs';
import {ratingSheets} from '../research-capture/visit-rating-sheets.mjs';
import {scoreOutcome} from '../research-execution/outcome-score.mjs';
import {createFormalProtocolAdapter,createSimulationProtocolAdapter} from './protocol-core-adapter.mjs';
test('protocol reference extension is private to its service instance graph',()=>{
 const deps=runtimeDependencies(),Legacy=deps.load('study-operations/study-operations.service','StudyOperationsService');
 const check=deps.load('study-operations/protocol-fixed-references','checkProtocolFixedReferences');
 const first=createSimulationProtocolAdapter({...deps,resolveCase:async()=>null}),second=createSimulationProtocolAdapter({...deps,resolveCase:async()=>null});
 assert.notEqual(first.load('study-operations/study-operations.service','StudyOperationsService'),Legacy);
 assert.notEqual(first.load('study-operations/study-operations.service','StudyOperationsService'),second.load('study-operations/study-operations.service','StudyOperationsService'));
 assert.equal(deps.load('study-operations/study-operations.service','StudyOperationsService'),Legacy);
 assert.equal(deps.load('study-operations/protocol-fixed-references','checkProtocolFixedReferences'),check);
});

const scope={tenantId:'t',studyGroupId:'g',researchProjectId:'p'};
const author={...scope,accountId:'author'},reviewer={...scope,accountId:'reviewer'};
const deps=runtimeDependencies(),formal=createFormalProtocolAdapter(deps);
const Operations=formal.load('study-operations/study-operations.service','StudyOperationsService');
const buildFindings=deps.load('study-operations/protocol-release-policy','buildProtocolReleaseFindings');
const policyHash=deps.load('study-operations/execution-policy-gate','policyContentHash');
function fixture(){
 const now=new Date(),audit=[];
 const form={...scope,...getSourceFormProfile('phq9-zh-CN-v1'),id:'f',versionNumber:1,status:'published',lockedAt:now,
  templateTenantId:'t',templateStudyGroupId:'g',templateResearchProjectId:'p',templateStatus:'active'};
 const row={...scope,...scoreOutcome(form,'primary','V1'),id:'o',status:'published',publishedAt:now};
 const rows=[row],forms=[form];
 const requirement={kind:'form_response',code:'phq',name:'PHQ-9',required:true,config:{formVersionId:'f'}};
 const visit={id:'v',code:'V1',name:'基线',anchor:'enrollment',targetDayOffset:0,windowBeforeDays:0,windowAfterDays:0,required:true,allowRepeat:false,requirements:[requirement]};
 const protocol={...scope,id:'pr',status:'draft',purpose:'复核基线量表总分',primaryOutcomes:[{outcomeDefinitionId:'o',versionNumber:1}],secondaryOutcomes:[],visitPlans:[visit]};
 const findings=buildFindings(protocol,{});
 const sections=Object.fromEntries(['ethics','screening','researchConsent','dataUse','withdrawal','safety','site','blinding','captureReview'].map(k=>[k,
  {status:'not_applicable',source:'合成研究',reason:'引用单测',decidedBy:'author',decidedAt:now.toISOString()}]));
 Object.assign(sections.site,{status:'configured',mode:'study_wide'});
 Object.assign(sections.captureReview,{status:'configured',rules:{correction:'review',locking:'review',unlocking:'review',reviewResponsibility:'reviewer',reviewIndependence:'required'}});
 const policy={id:'policy',createdBy:'author',status:'draft',sections,contentHash:policyHash(sections)};
 const tx={
  $queryRaw:async(sql,id)=>{
   const query=sql.join('?');
   if(query.includes('public.study_execution_policy_version'))return[policy];
   if(query.includes('public.outcome_definition'))return rows.filter(x=>x.id===id);
   if(query.includes('public.form_version'))return forms.filter(f=>f.id===id);
   if(query.includes('FOR UPDATE'))return[{id}];
   throw Error(query);
  },
  $executeRaw:async sql=>{
   const query=sql.join('?');
   if(query.includes('UPDATE public.study_execution_policy_version'))Object.assign(policy,{status:'approved',reviewedBy:'reviewer',reviewedAt:now});
   else if(query.includes('UPDATE public.study_protocol_version')){protocol.status='approved';policy.approvedPolicyHash=policy.contentHash;}
   else throw Error(query);
   return 1;
  },
  studyProtocolVersion:{
   findFirst:async({where})=>where.status==='executing'?null:{...protocol},
   updateMany:async({data})=>{Object.assign(protocol,data);return{count:1};},
   update:async({data})=>Object.assign(protocol,data)
  },
  visitPlan:{findMany:async()=>protocol.visitPlans},
  protocolReleaseCheck:{findMany:async()=>[{findings}]},
  formVersion:{findMany:async({where})=>{assert.deepEqual(where,{...scope,id:{in:forms.map(f=>f.id)}});return forms;}},
  outcomeDefinition:{findMany:async({where})=>{assert.deepEqual(where,{...scope,id:{in:rows.map(x=>x.id)}});return rows;}},
  auditLog:{create:async({data})=>audit.push(data.action)}
 };
 const service=new Operations({},{}),args=[tx,'g','p'];
 return{tx,protocol,row,rows,forms,form,visit,requirement,audit,
  read:()=>service.fixedReferenceStatusInTransaction(tx,'t','g','p','pr'),
  submit:()=>service.transitionProtocolInTransaction(author,'pr','pending_review',undefined,...args),
  approve:()=>service.approveProtocolInTransaction(reviewer,'pr','policy',policy.contentHash,...args),
  activate:()=>service.activateProtocolInTransaction(reviewer,'pr',...args)};
}

test('real core rechecks the fixed score at submission, approval and activation and retains the audit trail',async()=>{
 const f=fixture();
 const legacy=deps.load('study-operations/protocol-fixed-references','checkProtocolFixedReferences');
 assert.deepEqual((await legacy(f.tx,scope,f.protocol)).issues.map(x=>x.code),['OUTCOME_SOURCE_UNSUPPORTED']);
 assert.deepEqual(await f.read(),{ready:true,issues:[]});
 for(const step of [f.submit,f.approve,f.activate]){
  f.requirement.required=false;
  await assert.rejects(step,e=>e.getResponse?.().code==='PROTOCOL_FIXED_REFERENCES_INVALID'&&e.getResponse().issues[0].code==='FORM_SCORE_OUTCOME_UNBOUND');
  f.requirement.required=true;
  await step();
 }
 assert.equal(f.protocol.status,'executing');
 assert.deepEqual(f.audit,['study_protocol_transition','study_protocol_approve','study_protocol_activate']);
});

test('mixed sources preserve legacy validation and a deduplicated unsupported-source issue cannot hide an unknown source',async()=>{
 const f=fixture(),field={...f.row,id:'q',role:'secondary',sourceType:'data_field',dataFieldKey:'phq9_q1',scoreKey:null};
 f.rows.push(field);f.protocol.secondaryOutcomes.push({outcomeDefinitionId:'q',versionNumber:1});
 assert.equal((await f.read()).ready,true);
 field.dataFieldKey='missing';
 assert.deepEqual((await f.read()).issues.map(x=>x.code),['OUTCOME_SOURCE_UNBOUND']);
 field.sourceType='unknown';
 assert.deepEqual((await f.read()).issues.map(x=>x.code),['OUTCOME_SOURCE_UNSUPPORTED']);
});

test('fixed scores reject changes to identity, version, role, visit, digest, template, publication, scope or required capture',async()=>{
 for(const mutate of [
  f=>f.row.key='legacy',f=>f.row.scoreKey='other',f=>f.row.unit='other',f=>f.row.versionNumber++,f=>f.row.role='secondary',
  f=>f.row.timepointCode='V2',f=>f.row.status='draft',f=>f.row.tenantId='other',f=>f.form.studyGroupId='other',
  f=>f.form.versionNumber++,f=>f.form.schema.fields[0].label='changed',f=>f.form.scoring={},f=>f.form.templateStatus='inactive',
  f=>f.visit.required=false,f=>f.visit.allowRepeat=true,f=>f.form.lockedAt=null,f=>f.visit.requirements.push(f.requirement),f=>f.visit.requirements=[],f=>f.protocol.visitPlans.push(f.visit)
 ]){
  const f=fixture();mutate(f);assert.equal((await f.read()).ready,false,String(mutate));
 }
});

test('only unregistered studies in a simulation runtime may take the formal route',async()=>{
 const f=fixture();
 let registered=null;
 const {policy}=createSimulationProtocolAdapter({...deps,resolveCase:async()=>registered});
 assert.equal((await policy.checkProtocolFixedReferences(f.tx,scope,f.protocol)).ready,true);
 registered={protocolVersionId:'different'};
 assert.equal((await policy.checkProtocolFixedReferences(f.tx,scope,f.protocol)).ready,false);
});

test('PHQ-9, table 5 and HAMD-17 outcomes bind separately at the same visit',async()=>{
 const f=fixture();
 for(const [id,profile] of [['table5',getSourceFormProfile('fang-2023-table5-v1')],['hamd',ratingSheets.find(x=>x.scoring.algorithm==='hamd17-items-v1')]]){
  const form={...f.form,...profile,id};
  const row={...f.row,...scoreOutcome(form,'secondary','V1'),id:'o_'+id};
  f.forms.push(form);f.rows.push(row);
  f.visit.requirements.push({...f.requirement,code:id,config:{formVersionId:id}});
  f.protocol.secondaryOutcomes.push({outcomeDefinitionId:row.id,versionNumber:1});
 }
 assert.deepEqual(await f.read(),{ready:true,issues:[]});
 f.visit.requirements[1].required=false;
 assert.deepEqual((await f.read()).issues.map(x=>x.code),['FORM_SCORE_OUTCOME_UNBOUND']);
});
