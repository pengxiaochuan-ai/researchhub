import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {normalizePolicySections} from '../research-execution/policy-input.mjs';
import {HAMD17_SIMULATION_ALGORITHM} from '../research-capture/hamd17-simulation-policy.mjs';
import {withVisitInstruments} from '../research-execution/visit-instruments.mjs';
import {studySummary} from '../../src/agent-study-conditions.js';
import {readAgentConditions} from './agent-conditions.mjs';

const {load}=runtimeDependencies();
const hash=load('study-operations/execution-policy-gate','policyContentHash');
const manifestHash=load('research-methods/data-quality-release-policy','canonicalManifestHash');
const s={tenantId:'tenant-a',studyGroupId:'group-a',researchProjectId:'project-a'};
const user={...s,accountId:'alice',authVersion:1,role:'researcher',isTenantAdmin:false};
const now=new Date('2026-01-01T00:00:00.000Z');

function fixture(){
 const policyStep={source:'private-source',reason:'private-reason',status:'not_applicable'};
 const configured=rules=>({...policyStep,status:'configured',rules});
 const sections=normalizePolicySections({
  ethics:policyStep,withdrawal:policyStep,safety:policyStep,blinding:policyStep,site:{...configured({}),mode:'study_wide'},
  screening:configured({criteria:'private-criteria',decisionMethod:'manual'}),
  researchConsent:configured({textVersion:'private-version',evidenceRequirement:'signed'}),
  dataUse:configured({scope:'private-scope',purposes:'private-purpose'}),
  captureReview:configured({correction:'yes',locking:'yes',unlocking:'yes',reviewResponsibility:'researcher',reviewIndependence:'required'}),
 },'creator',now);
 const policy={...s,id:'policy-id',status:'approved',protocolVersionId:'protocol-id',createdBy:'creator',reviewedBy:'reviewer',reviewedAt:now,sections,contentHash:hash(sections)};
 const form={...s,id:'form-id',template:{name:'已审核量表'},templateTenantId:s.tenantId,templateStudyGroupId:s.studyGroupId,
  templateResearchProjectId:s.researchProjectId,templateStatus:'active',status:'locked',lockedAt:now,versionNumber:3,
  schema:{fields:[{key:'value',label:'private-label',type:'number'}]},scoring:null};
 const requirement={kind:'form_response',code:'private-code',name:'private-name',required:true,config:{formVersionId:form.id,allowedCaptureModes:['researcher','patient_h5']}};
 const plan={sequence:1,code:'V1',name:'private-title',anchor:'enrollment',required:true,targetDayOffset:0,windowBeforeDays:0,windowAfterDays:2,
  requirements:[requirement,{kind:'modality_file',required:true,config:{modality:'eeg',note:'private-note'}}]};
 const outcome={...s,id:'outcome-id',status:'published',publishedAt:now,sourceType:'data_field',timepointCode:plan.code,dataFieldKey:'value',versionNumber:1};
 const protocol={id:policy.protocolVersionId,lockedAt:now,status:'executing',approvedBy:policy.reviewedBy,approvedPolicyVersionId:policy.id,
  approvedPolicyHash:policy.contentHash,versionNumber:2,primaryOutcomes:[{outcomeDefinitionId:outcome.id,versionNumber:1}],visitPlans:[plan]};
 const decisions=[
  {kind:'screening',decision:'passed',method:'manual',evidence:'present',valid:true},
  {kind:'research_consent',decision:'granted',signer:'present',textVersion:'private-version',evidence:'present',valid:true},
  {kind:'data_use_consent',decision:'granted',signer:'present',scope:'private-scope',evidence:'present',valid:true},
 ];
 const state={actor:{role:'researcher',isTenantAdmin:false},registered:1,enabled:true,bindings:[{id:'bound-study'}],
  ctx:{tenantId:s.tenantId,studyGroupId:s.studyGroupId,executionProjectId:s.researchProjectId,studyId:'bound-study',capabilities:{canRead:true},workflowCapabilities:{canReadVisits:true}},
  role:{tenantId:s.tenantId,status:'active',menuPermissions:['workbench','subjects'],buttonPermissions:['study.execute']},
  policy,protocol,form,plan,requirement,decisions,outcome,rows:[{decisions}],queries:[]};
 const studies={resolveResearchStudyInTransaction:async(t,principal,id,action)=>{
  assert.equal(t,tx);assert.deepEqual(principal,user);assert.equal(id,'bound-study');assert.equal(action,'read');
  if(state.error)throw state.error;
  return state.ctx;
 }};
 const tx={
  account:{findFirst:async({where})=>{if('authVersion' in where)assert.deepEqual(where,{id:user.accountId,tenantId:s.tenantId,authVersion:1,status:'active',tenant:{status:'active'}});return state.actor;}},
  researchProjectMembership:{findFirst:async()=>({status:'active'})},
  studyGroupMembership:{findFirst:async()=>({role:state.role})},
  tenantFeatureEntitlement:{findFirst:async()=>state.enabled},
  subject:{count:async({where})=>{state.queries.push('registered');assert.deepEqual(where,{...s,deletedAt:null,acceptanceFixture:false});return state.registered;}},
  studyProtocolVersion:{
   findMany:async({where,select})=>{
    assert.deepEqual(where,{...s,status:'executing',acceptanceFixture:false});
    assert.deepEqual(select.visitPlans.where,s);assert.deepEqual(select.visitPlans.select.requirements.where,s);
    return protocol.status==='executing'?[protocol]:[];
   },
   findFirst:async({where})=>{assert.deepEqual(where,{...s,status:'approved',acceptanceFixture:false});return protocol.status==='approved'?protocol:null;},
  },
  studyExecutionPolicyVersion:{findFirst:async({where})=>{assert.deepEqual(where,{...s,id:policy.id,protocolVersionId:protocol.id,status:'approved'});return policy;}},
  formVersion:{findMany:async({where})=>{assert.deepEqual(where,{...s,id:{in:[form.id]},status:{in:['published','locked']},lockedAt:{not:null},template:{...s,status:'active'}});return [form];}},
  scaleVersion:{findMany:async({where})=>{assert.deepEqual(where.id.in,[state.scale.id]);assert.deepEqual(where.OR,[{tenantId:s.tenantId},{tenantId:null}]);assert.deepEqual(where.definition.OR,where.OR);return [state.scale];}},
  $queryRaw:async(strings,...values)=>{
   const sql=strings.join('?');assert.doesNotMatch(sql,/\b(INSERT|UPDATE|DELETE)\b/i);
   if(sql.includes('study_binding')){assert.deepEqual(values,Object.values(s));return state.bindings;}
   if(sql.includes('public.form_version'))return [form];
   if(sql.includes('public.outcome_definition'))return [outcome];
   if(sql.includes('public.scale_version_item'))return [state.item];
   if(sql.includes('public.scoring_rule'))return [state.rule];
   if(sql.includes('public.scale_version'))return [state.scale];
   assert.match(sql,/study_participation_event/);assert.match(sql,/ev.sequence DESC/);
   assert.match(sql,/sub\."deletedAt" IS NULL/);assert.match(sql,/NOT en\."acceptanceFixture"/);assert.match(sql,/NOT sub\."acceptanceFixture"/);
   assert.match(sql,/en\."withdrawnAt" IS NULL/);assert.match(sql,/en.status IN \('enrolled','grouped','in_progress'\)/);
   assert.deepEqual(values,[policy.contentHash,policy.id,...Object.values(s),protocol.id]);state.queries.push('eligible');return state.rows;
  },
 };
 return {read:(principal=user)=>readAgentConditions(tx,principal,{studies,load}),state};
}

test('project, current account and signed-in read permission are all required',async()=>{
 for(const alter of [f=>f.actor=null,f=>f.bindings=[],f=>f.bindings.push({id:'duplicate'}),f=>f.ctx.executionProjectId='other',
  f=>f.ctx.studyGroupId='other',f=>f.ctx.tenantId='other',f=>f.ctx.capabilities.canRead=false,f=>f.error={status:404},f=>f.error={status:403}]){
  const {state,read}=fixture();alter(state);assert.equal(await read(),null);assert.deepEqual(state.queries,[]);
 }
 const {state,read}=fixture();assert.equal(await read({...user,researchProjectId:null}),null);
 state.error=new Error('unexpected database failure');await assert.rejects(read(),/database failure/);
});

test('subject listing and participation are separate permissions, and disabled execution leaks no conditions',async()=>{
 const {state,read}=fixture();
 state.role.buttonPermissions=[];
 assert.deepEqual((await read()).samples,{status:'restricted',registered:1,eligible:null});
 state.role.menuPermissions=['workbench'];state.role.buttonPermissions=['study.execute'];
 assert.deepEqual((await read()).samples,{status:'restricted',registered:null,eligible:null});
 state.ctx.workflowCapabilities.canReadVisits=false;
 assert.equal((await read()).protocol.status,'restricted');
 state.ctx.workflowCapabilities.canReadVisits=true;state.enabled=false;
 assert.equal((await read()).protocol.status,'restricted');assert.deepEqual(state.queries,['registered']);
});

test('draft, approved and executing versions do not share availability or imply an analyzable sample',async()=>{
 const {state,read}=fixture();state.registered=0;state.protocol.status='draft';
 const draft=await read();assert.equal(draft.protocol.status,'none');assert.deepEqual(draft.samples,{status:'unavailable',registered:0,eligible:null});
 state.protocol.status='approved';
 const approved=await read();assert.equal(approved.protocol.status,'approved');assert.equal(approved.samples.eligible,null);
 assert.deepEqual(state.queries,['registered','registered']);
 state.protocol.status='executing';state.rows=[];
 const live=await read();assert.deepEqual(live.samples,{status:'verified',registered:0,eligible:0});
});

test('only the latest valid participation decisions count, without identities or free-form content',async()=>{
 const {state,read}=fixture();
 for(const alter of [d=>d.pop(),d=>d[0].decision='failed',d=>d[2].decision='withdrawn',d=>d[1].textVersion='old',
  d=>d[1].signer=null,d=>d[2].scope='different',d=>d[0].valid=false,d=>d[2].evidence=null,d=>d.push({kind:'exit',valid:true})]){
  const decisions=structuredClone(state.decisions);alter(decisions);state.rows.push({decisions});
 }
 state.registered=state.rows.length;
 const result=await read();
 assert.deepEqual(result.samples,{status:'verified',registered:10,eligible:1});
 assert.deepEqual(result.protocol,{status:'executing',version:2,simulationOnly:false,forms:[{kind:'form_response',name:'已审核量表',version:3,simulationOnly:false}],
  visits:[{order:1,anchor:'enrollment',day:0,windowBefore:0,windowAfter:2,required:true,requiredForms:1,formIndexes:[0],modes:['researcher','patient_h5'],modalities:[{kind:'eeg',required:true,simulationOnly:false}]}]});
 assert.doesNotMatch(JSON.stringify(result),/private-|tenant-a|group-a|project-a|alice|bound-study|-id|reviewer/);
});

test('broken approval, changed policy, stale template or invalid fixed version fail closed',async()=>{
 for(const alter of [f=>f.protocol.approvedBy=null,f=>f.protocol.approvedPolicyHash='stale',f=>f.policy.sections.dataUse.rules.scope='changed',
  f=>f.policy.reviewedAt=null,f=>f.form.templateResearchProjectId='other',f=>f.form.templateStatus='retired',f=>f.form.status='draft',f=>f.form.schema.fields=[],f=>f.outcome.sourceType='form_score']){
  const {state,read}=fixture();alter(state);
  const result=await read();assert.equal(result.protocol.status,'unavailable');assert.equal(result.samples.eligible,null);assert.deepEqual(state.queries,['registered']);
 }
});

test('published scale needs frozen scoring materials and version approval, repeated references deduplicate',async()=>{
 const {state,read}=fixture();
 const scale={versionLabel:'V1',language:'zh',accessLevel:'B',licenseStatus:'licensed',missingRule:'incomplete_invalid'};
 const item={itemNo:'q1',label:'private-label',minScore:0,maxScore:1,step:1,reverse:false,subscaleKey:null,order:1};
 const rule={operatorKey:'deterministic_sum',operatorVersion:'v1',config:{},missingRule:scale.missingRule,checksum:'test'};
 state.scale={...scale,id:'scale-id',status:'published',versionNumber:1,publishedAt:now,tenantId:null,definitionTenantId:null,definitionCode:'TEST',
  definition:{name:'测试量表'},contentHash:manifestHash({...scale,items:[item],rules:[rule]})};
 state.item={...item,scaleVersionId:state.scale.id,tenantId:null};
 state.rule={...rule,scaleVersionId:state.scale.id,tenantId:null,status:'published',publishedAt:now};
 state.plan.requirements.push({kind:'scale',code:'TEST',required:true,config:{scaleVersionId:state.scale.id}});
 state.protocol.visitPlans.push({...state.plan,code:'V2',sequence:2,targetDayOffset:14});
 const result=await read();
 assert.equal(result.protocol.forms.length,2);assert.deepEqual(result.protocol.forms[0],{kind:'scale',name:'测试量表',version:1,simulationOnly:false});
 assert.equal(result.protocol.visits[1].requiredForms,2);
 assert.deepEqual(result.protocol.visits.map(v=>v.formIndexes),[[1,0],[1,0]]);
 assert.doesNotMatch(JSON.stringify(result),/scale-id|form-id|private-/);
 state.protocol.visitPlans[1].requirements=[state.requirement];
 assert.deepEqual((await read()).protocol.visits.map(v=>v.formIndexes),[[1,0],[1]]);

 state.item.maxScore=7;assert.equal((await read()).protocol.status,'unavailable');
 state.item.maxScore=1;state.scale.tenantId='other';assert.equal((await read()).protocol.status,'unavailable');
});

const catalogue=withVisitInstruments({forms:[]},{...s,executionProjectId:s.researchProjectId,capabilities:{canConfigure:true}}).forms;
function fixedInstrument(item=catalogue.find(f=>f.schema.visitInstrument.key==='phq9-zh-CN-v1')){
 const f=fixture(),{form,protocol,requirement,outcome}=f.state;
 const {id,templateId,versionNumber,schema,scoring,name,templateKey}=structuredClone(item);
 Object.assign(form,{id,templateId,versionNumber,schema,scoring:scoring??null,template:{name,key:templateKey}});
 Object.assign(requirement.config,{formVersionId:id,allowedCaptureModes:item.allowedCaptureModes});
 outcome.dataFieldKey=schema.fields[0].key;
 protocol.status='approved';
 return f;
}

test('approved built-in PHQ-9 stays a form response in capture and a single versioned scale in the study answer',async()=>{
 const {state,read}=fixedInstrument();
 state.protocol.visitPlans.push({...state.plan,code:'V2',sequence:2,targetDayOffset:14});
 const answer=await read();
 assert.equal(answer.protocol.status,'approved');
 assert.deepEqual(answer.protocol.forms,[{kind:'scale',name:'PHQ-9（简体中文·中国大陆）',version:1,simulationOnly:false}]);
 assert.deepEqual(answer.protocol.visits.map(v=>v.formIndexes),[[0],[0]]);
 assert.equal(state.requirement.kind,'form_response');
 assert.equal(answer.samples.eligible,null);
 assert.doesNotMatch(JSON.stringify(answer),/rhvi_|phq9_q|sha256|numeric-sum|visitInstrument/);
 const summary=studySummary({...answer,equipment:{state:'verified'},priority:'change'});
 assert.match(summary.forms,/量表「PHQ-9.*」v1/);
 assert.match(summary.topic,/脑电变化与同期量表「PHQ-9/);
 assert.match(summary.protocol,/已批准，未启用/);
 state.protocol.status='draft';
 assert.deepEqual((await read()).protocol.forms,[]);
});

test('only scored questionnaire and rating instruments count, not external score records or CRFs',async()=>{
 for(const item of catalogue){
  const {protocol}=await fixedInstrument(item).read();
  assert.equal(protocol.status,'approved',item.name);
  assert.equal(protocol.forms[0].kind,item.scoring?'scale':'form_response',item.name);
 }
});

test('invalid direct catalogue bindings fail closed, and a copied ordinary form cannot claim scale status',async()=>{
 for(const alter of [
  f=>f.versionNumber++,f=>f.template.name+='!',f=>f.template.key+='!',f=>f.templateId+='!',f=>f.status='published',
  f=>f.scoring.algorithm='other',f=>f.schema.visitInstrument.source.sha256='changed',f=>f.schema.fields[0].label='changed',
  f=>f.id='rhvi_foreign_project'
 ]){
  const {state,read}=fixedInstrument();
  alter(state.form);state.requirement.config.formVersionId=state.form.id;
  assert.equal((await read()).protocol.status,'unavailable',String(alter));
 }
 const {state,read}=fixedInstrument();
 state.requirement.config.formVersionId=state.form.id='ordinary';
 assert.equal((await read()).protocol.forms[0].kind,'form_response');
});

test('simulation-only forms cannot use H5 and feature-only requirements cannot imply device availability',async()=>{
 const {state,read}=fixture();state.form.scoring={algorithm:HAMD17_SIMULATION_ALGORITHM};
 assert.equal((await read()).protocol.status,'unavailable');
 state.requirement.config.allowedCaptureModes=['researcher'];
 state.plan.requirements[1].config.sourceKind='synthetic_preprocessed_features';
 state.plan.requirements.push({kind:'modality_file',required:false,config:{modality:'private-unknown'}});
 const result=await read();
 assert.equal(result.protocol.simulationOnly,true);assert.equal(result.protocol.forms[0].simulationOnly,true);
 assert.deepEqual(result.protocol.visits[0].modes,['researcher']);
 assert.deepEqual(result.protocol.visits[0].modalities,[{kind:'eeg',required:true,simulationOnly:true},{kind:'other',required:false,simulationOnly:false}]);
});
