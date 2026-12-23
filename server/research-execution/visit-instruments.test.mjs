import test from 'node:test';
import assert from 'node:assert/strict';
import {withVisitInstruments,fixVisitInstruments,checkVisitForms} from './visit-instruments.mjs';
import {assignedAt,visitRequirement,referenceHits,matchesInstrument} from '../../src/visit-instruments.js';
import {allowedModes} from '../research-capture/forms.mjs';
import {buildFormalConfiguration} from './preparation-handoff.mjs';

const user={tenantId:'tenant',accountId:'configurer'};
const ctx={tenantId:'tenant',studyGroupId:'group',executionProjectId:'research',capabilities:{canConfigure:true}};
const candidates={forms:[],scales:[],outcomes:[]};
const {forms,instrumentIndex:index}=withVisitInstruments(candidates,ctx);
const form=k=>forms.find(f=>f.schema.visitInstrument.key===k);
const q=f=>visitRequirement('form_response',f);

test('only authorized setup exposes the catalogue. No reads create records or include simulated HAMD',()=>{
 assert.equal(withVisitInstruments(candidates,{...ctx,capabilities:{canConfigure:false}}),candidates);
 assert.equal(candidates.forms.length,0);
 assert.equal(index.length,158);
 assert.equal(index.filter(x=>x.id.startsWith('T')).length,119);
 assert.equal(index.filter(x=>x.priority==='P0').length,56);
 assert.equal(forms.length,18);
 assert.equal(new Set(forms.map(f=>f.id)).size,forms.length);
 for(const f of forms){
  assert(!f.simulationOnly&&!f.scoring?.simulationPolicy);
  assert.equal(f.status,'candidate');
  assert.deepEqual(allowedModes(f.scoring,f.schema),f.allowedCaptureModes);
  assert.match(f.schema.visitInstrument.source.sha256,/^[a-f0-9]{64}$/);
 }
 assert.deepEqual(forms.filter(f=>f.allowedCaptureModes.includes('patient_h5')).map(x=>x.schema.visitInstrument.key),['phq9-zh-CN-v1','gad7-zh-v1']);
 assert.equal(visitRequirement('form_response',{simulationOnly:true}),null);
});

test('lookup accepts aliases, tool IDs, full-width punctuation and distinguishes reference-only rows',()=>{
 for(const term of ['ＧＡＤ７','gad-7','焦虑','T016'])assert(matchesInstrument(form('gad7-zh-v1'),term,index));
 assert.equal(referenceHits('MoCA',index,forms).length,1);
 assert.equal(referenceHits('HAMD17',index,forms).length,0);
 assert.equal(forms.filter(f=>matchesInstrument(f,'HAMD17',index)).length,2);
 assert.equal(forms.filter(f=>matchesInstrument(f,'HAMD24',index)).length,1);
 assert(!forms.some(f=>matchesInstrument(f,'MoCA',index)));
});

test('one representation per instrument and visit, including alternate codes, with immutable titles',()=>{
 const first=form('hamd17-record-v1'),other=form('hamd17-items-v1');
 const byId=new Map(forms.map(f=>[f.id,f]));
 assert(assignedAt(other,[q(first)],forms));
 assert(!assignedAt(other,[],forms));
 assert.doesNotThrow(()=>checkVisitForms([q(first),q(form('hamd24-record-v1'))],byId));
 for(const x of [first,other])assert.throws(()=>checkVisitForms([q(first),{...q(x),code:'forged'}],byId),{code:'DUPLICATE_VISIT_FORM'});
 assert.throws(()=>checkVisitForms([{...q(first),name:'wrong'}],byId),{code:'VISIT_FORM_NAME_MISMATCH'});
});

test('fix only selected materials, once, in current study; reject foreign IDs, disabled templates and drift',async()=>{
 const templates=[],logs=[];
 const tx={
  formTemplate:{findMany:async()=>templates,create:async({data})=>templates.push({...data,versions:[]})},
  formVersion:{create:async({data})=>templates.find(t=>t.id===data.templateId).versions.push(structuredClone(data))},
  auditLog:{createMany:async({data})=>logs.push(data)}
 };
 const f=forms[0],save=(scope=ctx,actor=user)=>fixVisitInstruments(tx,actor,scope,[f.id,f.id,'nonbuiltin'],'request-key');
 await assert.rejects(save({...ctx,executionProjectId:'other'}),{code:'VISIT_INSTRUMENT_CHANGED'});
 await assert.rejects(save(ctx,{...user,tenantId:'other'}),{code:'RESEARCH_FORBIDDEN'});
 await assert.rejects(save({...ctx,capabilities:{canConfigure:false}}),{code:'RESEARCH_FORBIDDEN'});
 assert.equal(templates.length,0);
 await save();await save();
 assert.equal(templates.length,1);assert.equal(logs.length,1);
 assert.equal(logs[0].target,f.id);
 const [t]=templates,[v]=t.versions;
 assert.equal(v.status,'locked');assert.equal(v.createdBy,user.accountId);
 assert.equal(v.researchProjectId,ctx.executionProjectId);
 assert.equal(withVisitInstruments({...candidates,forms:[{...f,status:'locked'}]},ctx).forms.length,forms.length);
 t.status='archived';
 await assert.rejects(save(),{code:'VISIT_INSTRUMENT_CHANGED'});
 t.status='active';v.schema.fields[0].label='changed';
 await assert.rejects(save(),{code:'VISIT_INSTRUMENT_CHANGED'});
 assert.equal(logs.length,1);
});

test('five visits can reuse a fixed sheet while retaining a separately confirmed primary outcome',()=>{
 const visitKeys=['screen','base','w4','w8','w20'];
 const config={label:'合成方案',collection:{population:'合成',procedure:'对照原表',quality:'核实'},statistics:{objective:'合成'},outcomes:[],visits:visitKeys.map((key,i)=>({key,order:i+1,name:key,targetDayOffset:[-7,0,28,56,140][i],windowBeforeDays:0,windowAfterDays:0}))};
 const source={config,pico:{question:'合成问题',i:'甲',c:'乙'}},fixed=form('cesd-record-v1');
 const selection={anchor:'enrollment',forms:[{formVersionId:fixed.id,modes:['researcher'],required:true,visitKeys}],outcomeIds:['o']};
 const data={forms,outcomes:[{id:'o',sourceType:'data_field',role:'primary',timepointCode:'W8',dataFieldKey:'cesd_result',versionNumber:1}]};
 const plans=buildFormalConfiguration(source,selection,data).visitPlans;
 assert.equal(plans.length,5);assert(plans.every(v=>v.requirements[0].config.formVersionId===fixed.id));
 selection.forms[0].modes=['patient_h5'];
 assert.throws(()=>buildFormalConfiguration(source,selection,data),{code:'PREPARATION_TRANSFER_BLOCKED'});
});

import {getSourceFormProfile} from '../research-capture/source-profiles.mjs';
import {occupiedVisits} from '../../src/visit-instruments.js';
import {sameFixedInstrument} from './visit-instruments.mjs';
test('old audited forms remain immutable and do not appear twice. Do not merge equal names alone',()=>{
 for(const k of ['phq9-zh-CN-v1','fang-2023-table5-v1']){
  const src=form(k),p=getSourceFormProfile(k);
  const old={id:'old',name:p.name,template:{status:'active',name:p.name},schema:p.schema,scoring:p.scoring,status:'locked',versionNumber:1,lockedAt:new Date()};
  const data=withVisitInstruments({...candidates,forms:[old]},ctx);
  assert.equal(data.forms.length,forms.length);
  assert.equal(old.schema.visitInstrument,undefined);
  assert(sameFixedInstrument({...src,template:old.template},old));
  assert(assignedAt(src,[q(old)],data.forms));
  assert(sameFixedInstrument({...src,template:old.template},{...old,status:'published'}));
  assert(!sameFixedInstrument({...src,template:old.template},{...old,status:'draft'}));
  old.schema.fields[0].label='drift';
  assert.equal(withVisitInstruments({...candidates,forms:[old]},ctx).forms.length,forms.length+1);
 }
 const alt=form('cesd-items-v1'),row={formVersionId:form('cesd-record-v1').id,visitKeys:['v2']};
 assert.deepEqual([...occupiedVisits(alt,[row],forms)],['v2']);
});
