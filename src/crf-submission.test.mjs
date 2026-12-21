import test from 'node:test';
import assert from 'node:assert/strict';
import {crfChoices,crfSelection,applyPublishedCrf} from './crf-submission.js';
import {matchesPublishedCrf} from './crf-publication.js';
import {availableOutcomes} from './preparation-handoff.js';

const visits=[{key:'baseline',order:1},{key:'follow',order:2}];
const field={key:'observation',label:'原始观测值'};
const form={id:'f',templateKey:'crf_'+'a'.repeat(40),versionNumber:1,schema:{fields:[field]}};
const outcome={id:'p',key:'crf_primary_'+'a'.repeat(40),versionNumber:1,dataFieldKey:field.key,
 timepointCode:'FOLLOW',role:'primary',sourceType:'data_field',definition:'直接测量',unit:'次'};
const rows=[{formVersionId:'f',modes:['researcher','participant'],visitKeys:[]},{formVersionId:'g',visitKeys:[]}];
const review={status:'published',published:{formVersionId:'f',outcomeId:'p'},snapshot:{
 visits,outcome:{fieldKey:field.key,visitKey:'follow'}}};
const materials={forms:[form],outcomes:[outcome]};

test('personal CRF does not choose a primary visit from repeated observations',()=>{
 const mapping={outcomeKey:outcome.key,fieldKey:field.key,visitKeys:['follow','baseline']};
 const config={form,visits,outcomes:[outcome],mappings:[mapping]};
 const [choice]=crfChoices(config);
 assert.deepEqual(choice.visits,visits);
 assert.equal(crfSelection(choice,''),null);
 assert.equal(crfSelection(choice,'third'),null);
 const wanted={outcomeKey:outcome.key,fieldKey:field.key,visitKey:'follow'};
 assert.deepEqual(crfSelection(choice,'follow'),wanted);
 mapping.visitKeys=['follow'];
 assert.deepEqual(crfSelection(crfChoices(config)[0],''),wanted);
 mapping.unit='分';
 assert.equal(crfSelection(crfChoices(config)[0],'follow'),null);
 mapping.visitKeys=[];
 assert.deepEqual(crfChoices(config),[]);
});
test('prefill only after publication, bound to the exact version, primary endpoint, visits and role',()=>{
 for(const status of ['pending','stale','returned'])assert.deepEqual(
  applyPublishedCrf(rows,{...review,status},visits,materials),{rows,outcomes:[]});
 const applied=applyPublishedCrf(rows,review,visits,materials);
 assert.deepEqual(applied.outcomes,['p']);
 assert.deepEqual(applied.rows[0],{formVersionId:'f',modes:['researcher'],required:true,visitKeys:['baseline','follow']});
 assert.equal(applied.rows[1],rows[1]);assert.deepEqual(rows[0].visitKeys,[]);
 assert.deepEqual(availableOutcomes(applied.rows,visits,materials),[outcome]);
 for(const patch of [{forms:[]},{outcomes:[]},{forms:[{...form,versionNumber:2}]},
  ...[{role:'secondary'},{timepointCode:'BASELINE'},{dataFieldKey:'other'}].map(p=>({outcomes:[{...outcome,...p}]}))]){
  assert.throws(()=>applyPublishedCrf(rows,review,visits,{...materials,...patch}),/已变化/);
 }
 assert.throws(()=>applyPublishedCrf(rows,review,visits.slice(1),materials),/已变化/);
});
test('a homonymous field from another CRF cannot stand in for a published primary',()=>{
 const other={...form,id:'g',templateKey:'crf_'+'b'.repeat(40)};
 for(const forms of [[],[other],[form,other],[{...form,versionNumber:2}]]){
  assert.equal(matchesPublishedCrf(outcome,forms),false);
  const selected=forms.map(f=>({formVersionId:f.id,visitKeys:['follow']}));
  assert.deepEqual(availableOutcomes(selected,visits,{forms,outcomes:[outcome]}),[]);
 }
 assert.equal(matchesPublishedCrf(outcome,[form]),true);
 assert.equal(matchesPublishedCrf({...outcome,key:'ordinary'},[other]),true);
});
