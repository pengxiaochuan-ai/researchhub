import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeConfiguration, revisionOf} from './protocols.mjs';

test('draft values preserve explicit zero, false and unconfirmed schedule', () => {
 const input={title:'Draft',purpose:'',primaryOutcomes:[],secondaryOutcomes:[],visitPlans:[{code:'V1',name:'Visit',sequence:1,anchor:null,targetDayOffset:null,windowBeforeDays:0,windowAfterDays:null,required:false,allowRepeat:false,requirements:[]}]};
 const item=normalizeConfiguration(input);
 assert.deepEqual([item.visitPlans[0].anchor,item.visitPlans[0].targetDayOffset,item.visitPlans[0].windowBeforeDays,item.visitPlans[0].required],[null,null,0,false]);
 assert.notEqual(revisionOf(item),revisionOf({...item,visitPlans:[{...item.visitPlans[0],targetDayOffset:0}]}));
});

test('new form requirement cannot use a template key or unknown version reference', () => {
 const base={title:'Draft',visitPlans:[{code:'V1',name:'Visit',sequence:1,anchor:null,targetDayOffset:null,windowBeforeDays:null,windowAfterDays:null,requirements:[{kind:'form_response',code:'F',name:'Form',config:{formTemplateKey:'legacy'}}]}]};
 assert.throws(()=>normalizeConfiguration(base),{code:'RESEARCH_INPUT_INVALID'});
});

test('fixed capture modes are explicit, nonempty, unique and remain absent for legacy researcher-only configuration',()=>{
 const make=config=>({title:'Draft',visitPlans:[{code:'V1',name:'Visit',sequence:1,requirements:[{kind:'form_response',code:'F',name:'Form',config}]}]});
 const old=normalizeConfiguration(make({formVersionId:'form'}));assert.equal(old.visitPlans[0].requirements[0].config.allowedCaptureModes,undefined);
 const explicit=normalizeConfiguration(make({formVersionId:'form',allowedCaptureModes:['researcher','patient_h5']}));assert.deepEqual(explicit.visitPlans[0].requirements[0].config.allowedCaptureModes,['researcher','patient_h5']);
 for(const modes of [[],['other'],['researcher','researcher'],'patient_h5'])assert.throws(()=>normalizeConfiguration(make({formVersionId:'form',allowedCaptureModes:modes})),e=>e.code==='RESEARCH_INPUT_INVALID');
});

import {newProtocolDraft,protocolLengthIssue} from '../../src/formal-preparation-session.js';
import {createProtocolConfigurationService} from './protocols.mjs';
function harness({feature=true,admin=false,owner=false,manager=true,button=true,intent={},protocols=[]}={}){
 const ctx={tenantId:'t',studyGroupId:'g',executionProjectId:'p',projectIntentId:'i',studyId:'s',capabilities:{canRead:true,canConfigure:admin||owner||manager,canCollect:false}};
 const tx={
  $queryRaw:async(strings)=>{const sql=strings.join('?');if(sql.includes('project_intent'))return[{id:'i',hub_key:'h',tenant_id:'t',...intent}];if(sql.includes('hub_role'))return owner?[{hub_key:'h',study_group_id:'g'}]:[];return[];},
  tenantFeatureEntitlement:{findFirst:async()=>feature?{id:'f'}:null},
  account:{findFirst:async()=>({role:admin?'tenant_admin':'researcher',isTenantAdmin:admin})},
  studyGroupMembership:{findFirst:async()=>({role:{tenantId:'t',status:'active',buttonPermissions:button?['study.configure']:[]}})},
  researchProject:{findFirst:async()=>({name:'Study'})},
  studyProtocolVersion:{findMany:async()=>protocols},
  formVersion:{findMany:async()=>[]},scaleVersion:{findMany:async()=>[]},outcomeDefinition:{findMany:async()=>[]},
 };
 const studies={withResearchStudyTransaction:async(_user,_id,op,fn)=>{if(op==='configure'&&!ctx.capabilities.canConfigure)throw Object.assign(new Error(),{status:403});return fn(tx,ctx);}};
 return createProtocolConfigurationService({studies,core:{}});
}
const principal={tenantId:'t',accountId:'u'};
test('canonical owner configuration does not require a group role',async()=>{
 const result=await harness({owner:true,button:false}).get(principal,'s');
 assert.equal(result.capabilities.canConfigure,true);assert.equal(result.capabilities.canCollect,false);
});
test('project manager without configure permission is read-only',async()=>{
 const service=harness({button:false});const result=await service.get(principal,'s');assert.equal(result.capabilities.canConfigure,false);
 await assert.rejects(()=>service.create(principal,'s',{requestKey:'abcdefgh',title:'x',visitPlans:[]}),{status:403});
});
test('feature disablement rejects even a tenant admin',async()=>{
 await assert.rejects(()=>harness({feature:false,admin:true}).get(principal,'s'),{code:'FEATURE_NOT_ENABLED'});
});

test('study overview does not regard an unconfirmed schedule as approved preparation', async()=>{
 const {protocolPreparation}=await import('../research-studies/commands.mjs');
 assert.equal(protocolPreparation([{status:'approved',visitPlans:[{anchor:null,targetDayOffset:null,windowBeforeDays:0,windowAfterDays:0}]}]).status,'protocol_required');
 assert.equal(protocolPreparation([{status:'approved',visitPlans:[{anchor:'enrollment',targetDayOffset:0,windowBeforeDays:0,windowAfterDays:0}]}]).status,'protocol_approved');
});

test('receipt replay cannot disclose a protocol from a Study whose access was revoked', async()=>{
 const {requestHash}=await import('../research-studies/contract.mjs');
 const body={requestKey:'receipt-key-a',expectedRevision:'a'.repeat(64),title:'Draft',purpose:'',primaryOutcomes:[],secondaryOutcomes:[],visitPlans:[]};
 const prior={request_hash:requestHash(body),action:'protocol.update',target_id:'protocol-a',result:{protocol:{id:'protocol-a',title:'private Study A'}}};
 const ctx={tenantId:'tenant',studyGroupId:'group-b',executionProjectId:'project-b',projectIntentId:'intent-b',studyId:'study-b',capabilities:{canRead:true,canConfigure:true,canCollect:false}};
 const tx={
  $queryRaw:async(strings)=>{const sql=strings.join('?');if(sql.includes('project_intent'))return[{id:'intent-b',hub_key:'hub-b'}];if(sql.includes('hub_role'))return[];if(sql.includes('rh_research.operation'))return[prior];return[];},
  tenantFeatureEntitlement:{findFirst:async()=>({id:'feature'})},
  account:{findFirst:async()=>({role:'researcher',isTenantAdmin:false})},
  studyGroupMembership:{findFirst:async()=>({role:{tenantId:'tenant',status:'active',buttonPermissions:['study.configure']}})},
  studyProtocolVersion:{findFirst:async({where})=>where.id==='protocol-a'&&where.researchProjectId==='project-a'?{id:'protocol-a'}:null},
 };
 const studies={withResearchStudyTransaction:async(_user,id,op,fn)=>{assert.equal(id,'study-b');assert.equal(op,'configure');return fn(tx,ctx);}};
 const service=createProtocolConfigurationService({studies,core:{}});
 await assert.rejects(()=>service.update({tenantId:'tenant',accountId:'actor'},'study-b','protocol-a',body),error=>error.status===404||error.status===403);
});

test('authorized same-key retry returns the saved receipt after revision changes', async()=>{
 const {requestHash}=await import('../research-studies/contract.mjs');
 const body={requestKey:'receipt-key-a',expectedRevision:'a'.repeat(64),title:'Draft',visitPlans:[]};
 const saved={protocol:{id:'protocol-a',revision:'b'.repeat(64)},receipt:{id:'receipt-a'}};
 const ctx={tenantId:'tenant',studyGroupId:'group-a',executionProjectId:'project-a',projectIntentId:'intent-a',studyId:'study-a',capabilities:{canRead:true,canConfigure:true,canCollect:false}};
 const tx={
  $queryRaw:async(strings)=>{const sql=strings.join('?');if(sql.includes('project_intent'))return[{id:'intent-a',hub_key:'hub-a'}];if(sql.includes('hub_role'))return[];if(sql.includes('rh_research.operation'))return[{request_hash:requestHash(body),action:'protocol.update',target_id:'protocol-a',result:saved}];return[];},
  tenantFeatureEntitlement:{findFirst:async()=>({id:'feature'})},account:{findFirst:async()=>({role:'researcher',isTenantAdmin:false})},
  studyGroupMembership:{findFirst:async()=>({role:{tenantId:'tenant',status:'active',buttonPermissions:['study.configure']}})},
  studyProtocolVersion:{findFirst:async({where})=>where.id==='protocol-a'&&where.researchProjectId==='project-a'?{id:'protocol-a',status:'draft'}:null},
 };
 const studies={withResearchStudyTransaction:async(_user,_id,_op,fn)=>fn(tx,ctx)};
 const result=await createProtocolConfigurationService({studies,core:{}}).update({tenantId:'tenant',accountId:'actor'},'study-a','protocol-a',body);
 assert.deepEqual(result,saved);
});

test('unknown requirement kind is rejected at the API boundary',()=>{
 const payload={title:'Draft',visitPlans:[{code:'V1',name:'Visit',sequence:1,anchor:null,targetDayOffset:null,windowBeforeDays:null,windowAfterDays:null,requirements:[{kind:'unknown_kind',code:'X',name:'Unknown',config:{}}]}]};
 assert.throws(()=>normalizeConfiguration(payload),{status:400,code:'RESEARCH_INPUT_INVALID'});
});

test('existing seven requirement kinds remain valid',()=>{
 const kinds=['scale','form_response','profile_field','modality_file','procedure','sample','confirmation'];
 const requirements=kinds.map(kind=>({kind,code:kind,name:kind,config:kind==='scale'?{scaleVersionId:'scale-v1'}:kind==='form_response'?{formVersionId:'form-v1'}:{}}));
 const result=normalizeConfiguration({title:'Draft',visitPlans:[{code:'V1',name:'Visit',sequence:1,anchor:null,targetDayOffset:null,windowBeforeDays:null,windowAfterDays:null,requirements}]});
 assert.deepEqual(result.visitPlans[0].requirements.map(item=>item.kind),kinds);
});

test('original requirements bind the exact code, modality, role and no caller-provided file',()=>{
 const plan=(...requirements)=>normalizeConfiguration({visitPlans:[{code:'V1',name:'入组',sequence:1,requirements}]});
 for(const modality of ['tongue','audio','eeg']){
  const config={modality,sourceKind:'raw'},q={name:'原件',kind:'modality_file',required:true,code:'RAW_'+modality.toUpperCase(),config};
  for(const extra of [{},{pairRole:'baseline'},{pairRole:'followup'}]){
   const value={...config,...extra};
   assert.deepEqual(plan({...q,config:value}).visitPlans[0].requirements[0].config,value);
  }
  for(const patch of [{code:'MISMATCH'},{required:false},{kind:'confirmation'},{config:{modality}},
   ...[{modality:'voice'},{fileId:'fake'},{sourceKind:'synthetic_preprocessed_features'},{pairRole:null},{pairRole:'V1'},{pairRole:['baseline']}].map(extra=>({config:{...config,...extra}}))]){
   assert.throws(()=>plan({...q,...patch}),{code:'RESEARCH_INPUT_INVALID'});
  }
  assert.throws(()=>plan(q,q),{code:'RESEARCH_INPUT_INVALID'});
 }
});

const project={
 title:'合成研究',question:'两次观察有何变化？',research_type:'前瞻性观察',
 pico:{p:'合成队列',i:'访视观察',c:'基线',o:'量表评分变化'},privateNote:'hidden'
};
test('only the initial editable plan receives project text, never approved definitions or statistics',async()=>{
 const configuration=await harness({admin:true,intent:project}).get(principal,'s');
 assert.deepEqual(configuration.projectDefaults,{
  title:project.title,purpose:project.question+'\n拟观察结局：量表评分变化',populationSummary:'合成队列',
  methodsSummary:'研究类型：前瞻性观察\n干预或观察因素：访视观察\n对照：基线'
 });
 const draft=newProtocolDraft({...configuration,projectDefaults:{...configuration.projectDefaults,
  statisticsSummary:'unapproved',primaryOutcomes:['unapproved'],visitPlans:['unapproved']}},{studyId:'s'});
 assert.deepEqual(draft,{...configuration.projectDefaults,statisticsSummary:'',primaryOutcomes:[],secondaryOutcomes:[],visitPlans:[]});
 assert.equal(protocolLengthIssue(draft),'');
 assert.equal(normalizeConfiguration(draft).purpose,draft.purpose);
 draft.title='自行修改';
 assert.equal(configuration.projectDefaults.title,project.title);
});
test('never offer project text to a reader, a mismatched target, or a study with a version',async()=>{
 for(const [options,id] of [
  [{button:false},'s'],[{owner:true},'other'],[{intent:{...project,id:'other'}},'s'],
  [{intent:{...project,tenant_id:'other'}},'s'],
  ...['draft','executing','archived'].map(status=>[{protocols:[{id:'existing',status,title:'手动填写',visitPlans:[]}]},'s'])
 ]){
  const config=await harness({intent:project,...options}).get(principal,id);
  assert.equal(Object.hasOwn(config,'projectDefaults'),false);
  if(options.protocols)assert.equal(config.protocols[0].title,'手动填写');
 }
 const config=await harness({owner:true,intent:project}).get(principal,'s');
 for(const [route,overrides] of [[{studyId:'other'},{}],[{studyId:'s',protocolId:'missing'},{}],
  [{studyId:'s'},{capabilities:{canConfigure:false}}],[{studyId:'s'},{protocols:[{}]}]]){
  assert.equal(newProtocolDraft({...config,...overrides},route).title,'');
 }
});
test('optional project fields stay empty and overlong source text is preserved for explicit shortening',async()=>{
 const read=async intent=>newProtocolDraft(await harness({owner:true,intent}).get(principal,'s'),{studyId:'s'});
 const short=await read({title:'仅名称'});
 assert.equal(short.title,'仅名称');
 for(const k of ['purpose','populationSummary','methodsSummary','statisticsSummary'])assert.equal(short[k],'');
 const long=await read({...project,title:'名'.repeat(201),question:'问'.repeat(20000),pico:{i:'观'.repeat(10000),c:'比'.repeat(10000),o:'变化'}});
 assert.equal(long.title.length,201);
 assert.match(protocolLengthIssue(long),/方案名称/);
 long.title='缩短';
 assert.match(protocolLengthIssue(long),/研究目的/);
 long.purpose='修改';
 assert.match(protocolLengthIssue(long),/研究方法/);
});
