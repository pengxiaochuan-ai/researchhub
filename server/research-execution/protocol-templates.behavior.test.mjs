import test from 'node:test';
import assert from 'node:assert/strict';
import {createProtocolTemplateService} from './protocol-templates.mjs';
import {requestHash} from '../research-studies/contract.mjs';
import {FANG_TABLE5_ALGORITHM} from '../research-capture/fang-table5-policy.mjs';
import {HAMD17_SIMULATION_ALGORITHM} from '../research-capture/hamd17-simulation-policy.mjs';
const user={tenantId:'tenant',accountId:'actor',authVersion:0};
function harness({sameStudy=false}={}){
 const target={tenantId:'tenant',studyGroupId:'target-group',executionProjectId:'target-project',projectIntentId:'target-intent',studyId:'target',capabilities:{canConfigure:true}},source=sameStudy?{...target}:{...target,studyGroupId:'source-group',executionProjectId:'source-project',projectIntentId:'source-intent',studyId:'source'};
 const scoped=c=>({tenantId:c.tenantId,studyGroupId:c.studyGroupId,researchProjectId:c.executionProjectId});
 const state={protocols:[{...scoped(source),id:'source-p',title:'SYNTHETIC source',purpose:'purpose',status:'approved',versionNumber:4,acceptanceFixture:false,primaryOutcomes:[{outcomeDefinitionId:'source-o',versionNumber:2}],secondaryOutcomes:[],methodsSummary:null,populationSummary:null,statisticsSummary:null,visitPlans:[{id:'source-v',code:'V1',name:'baseline',sequence:1,anchor:'enrollment',anchorEventKey:null,targetDayOffset:0,windowBeforeDays:0,windowAfterDays:0,required:false,allowRepeat:false,requirements:[{id:'source-r',kind:'form_response',code:'F',name:'Form',required:false,config:{formVersionId:'source-f'}}]}]}],templates:[{...scoped(source),id:'source-t',key:'F',name:'Form',description:null,status:'active'}],forms:[],outcomes:[{...scoped(source),id:'source-o',key:'result',versionNumber:2,name:'Result',role:'primary',sourceType:'data_field',scaleVersionId:null,scoreKey:null,dataFieldKey:'x',unit:null,direction:null,timepointCode:'V1',status:'published',publishedAt:'2026-01-01'}],receipt:null,audits:[],current:null,scales:[],applicability:[]};
 state.forms=[{...scoped(source),id:'source-f',templateId:'source-t',versionNumber:3,status:'locked',schema:{fields:[{key:'x',label:'X',type:'number'}]},scoring:null,lockedAt:'2026-01-01',template:state.templates[0]}];
 const calls=[],options={sourceAllowed:true,targetAllowed:true,admin:true,button:true,sourceButton:true,sourceReady:true,targetReady:true,failNative:false,sourceManageRequiresCurrentRole:false};let n=0;
 const match=(row,where)=>Object.entries(where??{}).every(([k,v])=>typeof v==='object'&&v!==null?(v.in?v.in.includes(row[k]):v.gt!==undefined?row[k]>v.gt:v.contains!==undefined?row[k].toLowerCase().includes(v.contains.toLowerCase()):true):row[k]===v);
 const model=key=>({findMany:async({where,orderBy,take}={})=>state[key].filter(r=>match(r,where)).sort((a,b)=>orderBy?.versionNumber==='desc'?b.versionNumber-a.versionNumber:a.id.localeCompare(b.id)).slice(0,take??1000),findFirst:async({where}={})=>state[key].find(r=>match(r,where))??null,create:async({data})=>{const row={id:key+'-'+(++n),...data};if(key==='forms'){row.scoring??=null;row.template=state.templates.find(t=>t.id===row.templateId);}state[key].push(row);return row;}});
 const tx={
  $executeRaw:async(strings,...values)=>{const sql=strings.join('?');calls.push({sql,values});if(sql.includes('set_config'))state.current=values[4];if(sql.includes('INSERT INTO rh_research.operation'))state.receipt={id:values[0],request_hash:values[4],action:values[5],target_id:values[6],result:JSON.parse(values[7])};return 1;},
  $queryRaw:async(strings,...values)=>{const sql=strings.join('?');calls.push({sql,values});if(sql.includes('project_intent'))return [{id:'intent',hub_key:'hub'}];if(sql.includes('hub_role'))return [];if(sql.includes('rh_research.operation'))return state.receipt?[state.receipt]:[];if(sql.includes('study_binding'))return [{id:'source'}];if(sql.includes('public.scale_version v'))return state.scales.filter(s=>s.id===values[0]);if(sql.includes('scale_version_applicability'))return state.applicability;return [];},
  tenantFeatureEntitlement:{findFirst:async()=>({enabled:true})},account:{findFirst:async({where})=>({id:where.id,tenantId:'tenant',authVersion:0,role:options.admin?'tenant_admin':'researcher',isTenantAdmin:options.admin})},studyGroupMembership:{findFirst:async({where})=>({role:{tenantId:'tenant',status:'active',buttonPermissions:(where.studyGroupId==='source-group'?options.sourceButton:options.button)?['study.configure']:[]}})},
  researchProject:{findFirst:async({where})=>({id:where.id,name:'SYNTHETIC '+where.id})},studyProtocolVersion:model('protocols'),formTemplate:model('templates'),formVersion:model('forms'),scaleVersion:{findMany:async()=>state.scales.map(s=>({...s,definition:{code:s.definitionCode??'S',name:s.definitionName??'Scale'}}))},outcomeDefinition:model('outcomes'),auditLog:{createMany:async({data})=>state.audits.push(data)},
 };
 const studies={withResearchStudyTransaction:async(_user,id,_op,fn)=>{if(!options.targetAllowed)throw Object.assign(Error('denied'),{status:403});const old=structuredClone(state);try{state.current='target-project';return await fn(tx,target);}catch(e){Object.assign(state,old);throw e;}},resolveResearchStudyInTransaction:async(_tx,_user,id)=>{calls.push({resolve:id});
  if(id==='target'&&!sameStudy){
   if(!options.targetAllowed)throw Object.assign(Error('denied'),{status:403});
   state.current='target-project';return target;
  }
  if(!options.sourceAllowed)throw Object.assign(Error('denied'),{status:404});state.current='source-project';return options.sourceManageRequiresCurrentRole?{...source,capabilities:{...source.capabilities,canConfigure:_user.role==='tenant_admin'&&_user.isTenantAdmin===true}}:source;}};
 const core={fixedReferenceStatusInTransaction:async(_tx,_tenant,_group,project)=>{calls.push({fixed:project});const ready=project==='source-project'?options.sourceReady:options.targetReady;return {ready,issues:ready?[]:[{code:'UNREADY',message:'fixed materials unavailable'}]};},createProtocolVersionInTransaction:async(_actor,data,_tx,group,project)=>{calls.push({native:data,project,current:state.current});if(options.failNative)throw Error('native failed');const p={...scoped(target),...structuredClone(data),id:'new-p-'+(++n),versionNumber:5,status:'draft',acceptanceFixture:false,visitPlans:data.visitPlans.map((v,i)=>({...v,id:'new-v-'+i,requirements:v.requirements.map((q,j)=>({...q,id:'new-r-'+j}))}))};state.protocols.push(p);return p;}};
 const service=createProtocolTemplateService({studies,core,cursorSecret:'synthetic-test-cursor'});
 async function preview(){return service.preview(user,'target',sameStudy?'target':'source','source-p');}
 async function body(){const p=await preview();return {requestKey:'template-key-0001',sourceStudyId:sameStudy?'target':'source',sourceProtocolId:'source-p',sourceFingerprint:p.sourceFingerprint,targetFingerprint:p.targetFingerprint};}
 return {service,state,calls,options,preview,body,tx,target};
}
test('native draft creation copies exact null scoring and fixed outcome, restores target scope, persists original action/audit',async()=>{const h=harness(),before=structuredClone(h.state),b=await h.body(),result=await h.service.import(user,'target',b);assert.equal(result.protocol.status,'draft');assert.equal(result.receipt.authVersion,0);assert.equal(result.receipt.requestHash,requestHash(b));assert.equal(h.state.forms[1].scoring,null);assert.equal(h.state.forms[1].status,'locked');assert.equal(h.state.templates[1].sourceVersionId,'source-f');assert.equal(h.calls.find(c=>c.native).current,'target-project');assert.deepEqual(h.state.protocols[0],before.protocols[0]);assert.deepEqual(h.state.forms[0],before.forms[0]);assert.deepEqual(h.state.outcomes[0],before.outcomes[0]);assert.equal(h.state.audits[0].action,'researchhub.protocol.template.import');assert.deepEqual(h.calls.filter(c=>c.fixed).map(c=>c.fixed),['source-project','source-project','target-project']);assert.ok(h.calls.some(c=>c.sql?.includes('FOR UPDATE')));});
test('changed source schema or target state rejects without partial copies',async()=>{for(const change of [h=>h.state.forms[0].schema.fields[0].label='changed',h=>h.state.protocols.push({...h.state.protocols[0],researchProjectId:'target-project',studyGroupId:'target-group',id:'target-old'})]){const h=harness(),b=await h.body();change(h);await assert.rejects(()=>h.service.import(user,'target',b),{code:'PROTOCOL_TEMPLATE_STALE'});assert.equal(h.state.forms.length,1);assert.equal(h.state.receipt,null);}});
test('same original key replays once; receipt GET found:false stays unknown and current source authority is rechecked',async()=>{const h=harness();assert.deepEqual(await h.service.receipt(user,'target','missing-key',{requestHash:'a'.repeat(64)}),{found:false});const b=await h.body(),result=await h.service.import(user,'target',b),again=await h.service.import(user,'target',b);assert.deepEqual(again,result);assert.equal(h.calls.filter(c=>c.native).length,1);assert.equal((await h.service.receipt(user,'target',b.requestKey,{requestHash:requestHash(b)})).found,true);h.options.sourceAllowed=false;await assert.rejects(()=>h.service.receipt(user,'target',b.requestKey,{requestHash:requestHash(b)}),{status:404});});
test('source only-read manager lacking exact configure button is not a reusable template',async()=>{const h=harness();h.options.admin=false;h.options.sourceButton=false;await assert.rejects(()=>h.preview(),{status:404});h.options.admin=true;h.options.sourceAllowed=false;await assert.rejects(()=>h.preview(),{status:404});});
test('draft/fixture and cross-target source references cannot be imported',async()=>{for(const change of [p=>p.status='draft',p=>p.acceptanceFixture=true]){const h=harness();change(h.state.protocols[0]);await assert.rejects(()=>h.preview(),{status:404});}});
test('unknown nonempty configs block while existing literal fields retain exact source values',async()=>{const h=harness(),requirements=h.state.protocols[0].visitPlans[0].requirements;requirements.push({id:'u',kind:'procedure',code:'P',name:'P',required:true,config:{source:'private/record'}});assert.equal((await h.preview()).canImport,false);requirements.pop();requirements.push({id:'u',kind:'profile_field',code:'P',name:'P',required:true,config:{field:'onsetAge'}});assert.equal((await h.preview()).canImport,true);});
test('failure after definition copies rolls back the full import; target fixed core is mandatory',async()=>{for(const option of ['failNative','targetReady']){const h=harness(),b=await h.body(),before=structuredClone(h.state);h.options[option]=option==='failNative';await assert.rejects(()=>h.service.import(user,'target',b));assert.deepEqual(h.state,before);}});
test('exact source version copies are reused on a later new import, not overwritten or renamed',async()=>{const h=harness();await h.service.import(user,'target',await h.body());h.state.receipt=null;const b=await h.body();b.requestKey='template-key-0002';const result=await h.service.import(user,'target',b);assert.equal(h.state.forms.length,2);assert.equal(h.state.outcomes.length,2);assert.equal(result.origin.forms[0].reused,true);assert.equal(result.origin.outcomes[0].reused,true);});
test('outcome key/version conflicts and an empty reserved template key explicitly block',async()=>{const h=harness();h.state.outcomes.push({...h.state.outcomes[0],id:'conflict',researchProjectId:'target-project',studyGroupId:'target-group',unit:'different'});const p=await h.preview();assert.equal(p.canImport,false);assert.ok(p.blockers.some(x=>x.code==='PROTOCOL_TEMPLATE_COPY_CONFLICT'));});
test('candidate headers are only queried after source authority and cursor cannot cross actor/query',async()=>{const h=harness();h.options.sourceAllowed=false;const page=await h.service.list(user,'target',{});assert.deepEqual(page.items,[]);assert.equal(h.calls.some(c=>c.sql?.includes('JOIN public.study_protocol_version')),false);});

test('two fixed versions of the same source template retain separate exact version provenance',async()=>{const h=harness();h.state.forms.push({...h.state.forms[0],id:'source-f2',versionNumber:4,scoring:{algorithm:'original-operator'},schema:{fields:[{key:'y',label:'Y',type:'number'}]}});h.state.protocols[0].visitPlans[0].requirements.push({id:'source-r2',kind:'form_response',code:'F2',name:'Form 2',required:false,config:{formVersionId:'source-f2'}});const result=await h.service.import(user,'target',await h.body());assert.equal(result.origin.forms.length,2);assert.equal(new Set(result.origin.forms.map(f=>f.targetVersionId)).size,2);const copied=h.state.templates.filter(t=>t.researchProjectId==='target-project');assert.deepEqual(copied.map(t=>t.sourceVersionId).sort(),['source-f','source-f2']);assert.equal(new Set(copied.map(t=>t.key)).size,2);assert.deepEqual(h.state.forms.filter(f=>f.researchProjectId==='target-project').map(f=>f.scoring),[null,{algorithm:'original-operator'}]);});
test('candidate pagination is bounded and opaque cursor is bound to actor/search/authVersion',async()=>{const h=harness();for(let n=0;n<25;n++)h.state.protocols.push({...h.state.protocols[0],id:'source-p-'+String(n).padStart(2,'0')});const page=await h.service.list(user,'target',{limit:'10',search:'SYNTHETIC'});assert.equal(page.items.length,10);assert.ok(page.nextCursor);assert.equal(Buffer.from(page.nextCursor,'base64url').toString('utf8').includes('source-p'),false);const next=await h.service.list(user,'target',{limit:'10',search:'SYNTHETIC',cursor:page.nextCursor});assert.equal(new Set([...page.items,...next.items].map(p=>p.sourceProtocolId)).size,20);await assert.rejects(()=>h.service.list({...user,accountId:'other'},'target',{search:'SYNTHETIC',cursor:page.nextCursor}),{status:400});await assert.rejects(()=>h.service.list(user,'target',{search:'other',cursor:page.nextCursor}),{status:400});});
test('template key occupied by an empty target template blocks without silently renaming',async()=>{const h=harness(),key='wf02-'+requestHash({sourceTemplateId:'source-t',sourceVersionId:'source-f'}).slice(0,32);h.state.templates.push({id:'occupied-template',tenantId:'tenant',studyGroupId:'target-group',researchProjectId:'target-project',key,name:'different',status:'active'});assert.equal((await h.preview()).canImport,false);await assert.rejects(async()=>h.service.import(user,'target',await h.body()),{code:'PROTOCOL_TEMPLATE_COPY_CONFLICT'});});

test('same Study approved version can seed a new draft without changing the approved version',async()=>{const h=harness({sameStudy:true}),old=structuredClone(h.state.protocols[0]);const result=await h.service.import(user,'target',await h.body());assert.equal(result.protocol.status,'draft');assert.notEqual(result.protocol.id,old.id);assert.deepEqual(h.state.protocols[0],old);});
test('A/B published short-label scales rely on fixed material contract; C requires complete licensed text',async()=>{for(const accessLevel of ['A','B','C']){const h=harness();h.state.protocols[0].visitPlans[0].requirements.push({id:'s',kind:'scale',code:'S',name:'S',required:false,config:{scaleVersionId:'scale'}});h.state.scales=[{id:'scale',scaleDefinitionId:'scale-d',status:'published',versionNumber:1,accessLevel,licenseStatus:'incomplete_unlicensed',itemTextComplete:false,definitionCode:'S'}];const preview=await h.preview();assert.equal(preview.canImport,accessLevel!=='C');if(accessLevel==='C'){h.state.scales[0].licenseStatus='licensed';h.state.scales[0].itemTextComplete=true;assert.equal((await h.preview()).canImport,true);}}});
test('a repeated exact source compares mapped target fixed IDs as the same definition',async()=>{const h=harness();await h.service.import(user,'target',await h.body());const preview=await h.preview();assert.equal(preview.differences.find(d=>d.area==='primaryOutcomes').state,'same');assert.equal(preview.differences.find(d=>d.area==='visitPlans').state,'same');});

test('source resolve uses current transaction actor role, never a stale admin role from the request guard',async()=>{const h=harness();h.options.admin=false;h.options.sourceManageRequiresCurrentRole=true;await assert.rejects(()=>h.service.preview({...user,role:'tenant_admin',isTenantAdmin:true},'target','source','source-p'),{status:404});});

test('reviewed legacy forms cannot bypass native capture-mode constraints during template preview or import',async()=>{const h=harness();h.state.forms[0].scoring={algorithm:FANG_TABLE5_ALGORITHM};h.state.protocols[0].visitPlans[0].requirements[0].config.allowedCaptureModes=['patient_h5'];const preview=await h.preview();assert.equal(preview.canImport,false);assert.ok(preview.blockers.some(b=>b.code==='FORM_CAPTURE_MODE_NOT_SUPPORTED'));await assert.rejects(async()=>h.service.import(user,'target',await h.body()),{code:'PROTOCOL_TEMPLATE_BLOCKED'});});
test('existing synthetic preprocessed modality markers preview and import unchanged for tongue voice and eeg',async()=>{for(const modality of ['tongue','voice','eeg']){const h=harness(),config={modality,sourceKind:'synthetic_preprocessed_features',rawExtractionClaim:false},requirement={id:'synthetic-file',kind:'modality_file',code:'SYNTHETIC_FILE',name:'Synthetic preprocessed features',required:true,config};h.state.protocols[0].visitPlans[0].requirements.push(requirement);assert.equal((await h.preview()).canImport,true);const result=await h.service.import(user,'target',await h.body()),copied=result.protocol.visitPlans[0].requirements.find(q=>q.kind==='modality_file');assert.deepEqual(copied.config,config);assert.deepEqual(h.calls.find(c=>c.native).native.visitPlans[0].requirements.find(q=>q.kind==='modality_file').config,config);assert.deepEqual(h.state.protocols[0].visitPlans[0].requirements.at(-1),requirement);}});
test('synthetic modality markers never allow extraction claims unknown kinds missing markers or extra references',async()=>{const exact={modality:'tongue',sourceKind:'synthetic_preprocessed_features',rawExtractionClaim:false};const bad=[{...exact,rawExtractionClaim:true},{...exact,rawExtractionClaim:0},{...exact,rawExtractionClaim:null},{...exact,sourceKind:'raw_extraction'},{modality:'tongue',sourceKind:exact.sourceKind},{modality:'tongue',rawExtractionClaim:false},{...exact,modality:'fmri'},{...exact,fileId:'private-file'},{...exact,source:{ref:'private-file'}}];for(const config of bad){const h=harness();h.state.protocols[0].visitPlans[0].requirements.push({id:'bad-file',kind:'modality_file',code:'BAD_FILE',name:'Unsupported file',required:true,config});const preview=await h.preview();assert.equal(preview.canImport,false,JSON.stringify(config));assert.ok(preview.blockers.some(b=>b.code==='UNSUPPORTED_TEMPLATE_REFERENCE'));await assert.rejects(async()=>h.service.import(user,'target',await h.body()),{code:'PROTOCOL_TEMPLATE_BLOCKED'});assert.equal(h.calls.some(c=>c.native),false);}});
test('source fixed-ready does not make registered form_score portable to a new protocol in either Study scope',async()=>{for(const sameStudy of [false,true]){const h=harness({sameStudy});Object.assign(h.state.outcomes[0],{sourceType:'form_score',scoreKey:'phq9_total',dataFieldKey:null});const preview=await h.preview();assert.equal(h.options.sourceReady,true);assert.ok(h.calls.some(c=>c.fixed));assert.equal(preview.canImport,false);assert.ok(preview.blockers.some(b=>b.code==='TEMPLATE_OUTCOME_SOURCE_NOT_PORTABLE'));const before=structuredClone(h.state);await assert.rejects(async()=>h.service.import(user,'target',await h.body()),{code:'PROTOCOL_TEMPLATE_BLOCKED'});assert.deepEqual(h.state,before);assert.equal(h.calls.some(c=>c.native),false);}});
test('unknown outcome source types fail closed even when a source-specific adapter reports fixed-ready',async()=>{for(const sourceType of ['future_computed','raw_result','other']){const h=harness();h.state.outcomes[0].sourceType=sourceType;const preview=await h.preview();assert.equal(preview.canImport,false);assert.ok(preview.blockers.some(b=>b.code==='TEMPLATE_OUTCOME_SOURCE_NOT_PORTABLE'));await assert.rejects(async()=>h.service.import(user,'target',await h.body()),{code:'PROTOCOL_TEMPLATE_BLOCKED'});assert.equal(h.state.forms.length,1);assert.equal(h.state.receipt,null);}});


const selection={formIds:['source-f'],outcomeIds:['source-o']};
async function refFor(h){
 const {requestKey,...ref}=await h.body();
 return ref;
}
function addSecondForm(h,scoring=null){
 const other={...h.state.forms[0],id:'other-f',versionNumber:4,scoring};
 h.state.forms.push(other);
 h.state.protocols[0].visitPlans[0].requirements.push({id:'r2',kind:'form_response',code:'F2',name:'Form 2',required:true,config:{formVersionId:other.id}});
}

test('material selection copies only the requested locked definitions, preserves context, and creates no protocol',async()=>{
 const h=harness();
 addSecondForm(h);
 h.state.outcomes.push({...h.state.outcomes[0],id:'o2',key:'o2'});
 h.state.protocols[0].secondaryOutcomes.push({outcomeDefinitionId:'o2',versionNumber:2});
 const ref=await refFor(h);
 const result=await h.service.prepareMaterials(h.tx,user,h.target,ref,selection);
 assert.deepEqual(result.mapping,{forms:{'source-f':h.state.forms[2].id},outcomes:{'source-o':h.state.outcomes[2].id}});
 assert.equal(h.state.forms.length,3);assert.equal(h.state.outcomes.length,3);
 assert.equal(h.state.forms[2].status,'locked');assert.equal(h.state.outcomes[2].status,'published');
 assert.equal(result.formOrigin[0].reused,false);assert.equal(result.outcomeOrigin[0].reused,false);
 assert.equal(result.preview.sourceFingerprint,ref.sourceFingerprint);
 assert.equal(h.state.protocols.length,1);assert.equal(h.state.receipt,null);assert.deepEqual(h.state.audits,[]);
 assert.equal(h.state.current,h.target.executionProjectId);
 assert.deepEqual(h.calls.filter(c=>c.sql?.includes('public.research_project ')&&c.sql.includes('FOR UPDATE')).map(c=>c.values[0]),['source-project','target-project']);
 const next=await h.service.prepareMaterials(h.tx,user,h.target,await refFor(h),selection);
 assert.deepEqual(next.mapping,result.mapping);
 assert.equal(next.formOrigin[0].reused,true);assert.equal(next.outcomeOrigin[0].reused,true);
});

test('material selection rechecks both authorizations and fingerprints in the caller transaction',async()=>{
 for(const [mutate,status] of [
  [h=>{h.options.sourceAllowed=false;},404],[h=>{h.options.targetAllowed=false;},403],
  [h=>{h.options.admin=false;h.options.button=false;},403],[h=>{h.options.admin=false;h.options.sourceButton=false;},404],
  [h=>{h.state.protocols[0].status='draft';},404],[h=>{h.state.protocols[0].acceptanceFixture=true;},404],
  [h=>{h.state.forms[0].schema.fields[0].label='changed';},409],[h=>{h.options.sourceReady=false;},409],
  [h=>{h.state.templates.push({...h.state.templates[0],id:'target-t',studyGroupId:h.target.studyGroupId,researchProjectId:h.target.executionProjectId});},409]
 ]){
  const h=harness(),ref=await refFor(h);mutate(h);
  await assert.rejects(()=>h.service.prepareMaterials(h.tx,user,h.target,ref,selection),{status});
  assert.equal(h.state.forms.length,1);assert.equal(h.state.outcomes.length,1);
 }
});

test('material selection rejects injected definitions, unknown ids and duplicate values before copying anything',async()=>{
 const h=harness(),ref=await refFor(h);
 for(const invalid of [{...selection,formIds:['source-f','source-f']},{...selection,outcomeIds:['unknown']},{...selection,formIds:['unknown']},{...selection,forms:[{}]},{...selection,outcomeIds:undefined}]){
  await assert.rejects(()=>h.service.prepareMaterials(h.tx,user,h.target,ref,invalid),{status:400});
  assert.equal(h.state.forms.length,1);assert.equal(h.state.outcomes.length,1);
 }
});

test('material selection excludes simulation-only scoring without changing the approved template import contract',async()=>{
 const h=harness();addSecondForm(h,{algorithm:HAMD17_SIMULATION_ALGORITHM});
 const ref=await refFor(h),preview=await h.preview();
 const ordinary=preview.forms.find(f=>f.id==='source-f'),simulation=preview.forms.find(f=>f.id==='other-f');
 assert.equal(ordinary.simulationOnly,false);assert.deepEqual(ordinary.allowedCaptureModes,['researcher','patient_h5']);
 assert.equal(simulation.simulationOnly,true);assert.deepEqual(simulation.allowedCaptureModes,['researcher']);
 await assert.rejects(()=>h.service.prepareMaterials(h.tx,user,h.target,ref,{...selection,formIds:['source-f','other-f']}),{code:'PROTOCOL_TEMPLATE_SIMULATION_ONLY'});
 assert.equal(h.state.forms.length,2);assert.equal(h.state.outcomes.length,1);
 const result=await h.service.prepareMaterials(h.tx,user,h.target,ref,selection);
 assert.equal(result.formOrigin.length,1);assert.equal(result.formOrigin[0].sourceVersionId,'source-f');
 const original=await h.service.import(user,'target',await h.body());
 assert.equal(original.origin.forms.length,2);
});

test('same-study material selection keeps native fixed version IDs and does not create copies',async()=>{
 const h=harness({sameStudy:true}),ref=await refFor(h);
 const result=await h.service.prepareMaterials(h.tx,user,h.target,ref,selection);
 assert.deepEqual(result.mapping,{forms:{'source-f':'source-f'},outcomes:{'source-o':'source-o'}});
 assert.equal(result.formOrigin[0].reused,true);assert.equal(result.outcomeOrigin[0].reused,true);
 assert.equal(h.state.templates.length,1);assert.equal(h.state.forms.length,1);assert.equal(h.state.outcomes.length,1);
});

test('material selection rejects mismatched target scope, stale account and a conflicting outcome before inserts',async()=>{
 const h=harness(),ref=await refFor(h);
 for(const changed of [{tenantId:'other'},{studyGroupId:'other'},{executionProjectId:'other'}]){
  await assert.rejects(()=>h.service.prepareMaterials(h.tx,user,{...h.target,...changed},ref,selection),{status:404});
 }
 await assert.rejects(()=>h.service.prepareMaterials(h.tx,{...user,authVersion:1},h.target,ref,selection),{status:401});
 h.state.outcomes.push({...h.state.outcomes[0],id:'other',unit:'different',studyGroupId:h.target.studyGroupId,researchProjectId:h.target.executionProjectId});
 const conflict=await refFor(h);
 await assert.rejects(()=>h.service.prepareMaterials(h.tx,user,h.target,conflict,selection),{code:'PROTOCOL_TEMPLATE_COPY_CONFLICT'});
 assert.equal(h.state.templates.length,1);assert.equal(h.state.forms.length,1);assert.equal(h.state.outcomes.length,2);
});

test('approved original requirements survive template import with their paired visit role',async()=>{
 const h=harness(),requirements=['tongue','audio','eeg'].map(modality=>({
  id:'raw-'+modality,kind:'modality_file',code:'RAW_'+modality.toUpperCase(),name:modality,required:true,
  config:{sourceKind:'raw',modality,pairRole:'baseline'}
 }));
 h.state.protocols[0].visitPlans[0].requirements.push(...requirements);
 assert.equal((await h.preview()).canImport,true);
 const imported=await h.service.import(user,'target',await h.body());
 for(const q of requirements)assert.deepEqual(imported.protocol.visitPlans[0].requirements.find(x=>x.code===q.code).config,q.config);
});
