import test from 'node:test';
import assert from 'node:assert/strict';
import {fixedSchedule,availableOutcomes,templateReference} from './preparation-handoff.js';

const visits=[{key:'baseline'},{key:'followup'}];
const forms=['A','B','C'].map((id,i)=>({id,simulationOnly:i===2,allowedCaptureModes:['researcher','patient_h5'],schema:{fields:[{key:'x'}]}}));
const requirement=id=>({kind:'form_response',required:true,config:{formVersionId:id,allowedCaptureModes:['researcher']}});
const plans={visitPlans:[{code:'BASELINE',requirements:[requirement('A'),requirement('B')]},{code:'FOLLOWUP',requirements:[requirement('A')]}]};
test('approved plan preselects fixed versions on exactly the approved visits',()=>{
 const rows=fixedSchedule(forms,visits,plans);
 assert.deepEqual(rows.map(r=>[r.formVersionId,r.visitKeys,r.modes]),[['A',['baseline','followup'],['researcher']],['B',['baseline'],['researcher']]]);
 assert.deepEqual(fixedSchedule(forms,visits).map(r=>r.visitKeys),[[],[]]);
});
test('conflicting per-visit channel or required status never silently becomes a common assignment',()=>{
 for(const patch of [{required:false},{config:{formVersionId:'A',allowedCaptureModes:['patient_h5']}}]){
  const plan=structuredClone(plans);Object.assign(plan.visitPlans[1].requirements[0],patch);
  assert.deepEqual(fixedSchedule(forms,visits,plan)[0].visitKeys,[]);
 }
});
test('published outcomes must have one corresponding field at the chosen visit',()=>{
 const primary={timepointCode:'FOLLOWUP',dataFieldKey:'x',sourceType:'data_field'};
 const outcomes=[primary,{...primary,timepointCode:'BASELINE'},{...primary,sourceType:'scale'},{...primary,timepointCode:'NONE'}];
 const rows=fixedSchedule(forms,visits,plans);
 assert.deepEqual(availableOutcomes(rows,visits,{forms,outcomes}),[primary]);
 rows[0].visitKeys=['baseline'];
 assert.deepEqual(availableOutcomes(rows,visits,{forms,outcomes}),[]);
});
test('send only source identity and two version fingerprints',()=>{
 const ref={sourceStudyId:'s',sourceProtocolId:'p'};
 assert.deepEqual(templateReference({source:{...ref,title:'private'},configuration:plans,sourceFingerprint:'a',targetFingerprint:'b'}),{...ref,sourceFingerprint:'a',targetFingerprint:'b'});
 assert.equal(templateReference(null),null);
});

test('a channel change requires explicit selection instead of defaulting an incompatible visit',()=>{
 const restricted=[{...forms[0],allowedCaptureModes:['patient_h5']}];
 assert.deepEqual(fixedSchedule(restricted,visits,plans)[0].visitKeys,[]);
});
