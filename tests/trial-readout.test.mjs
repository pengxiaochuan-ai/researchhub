import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trialReadout,trialAnswer} from '../pages/shared/trial-readout.js';

const label='Main measures The primary outcome measure was the Functional Rating Scale (FRS).';
const profile={
 kind:'complex',
 intervention:{label:'训练',refs:[0]},comparator:{label:'需核对',refs:[0]},
 outcomes:{label,refs:[1]},
 passages:[{start:15,quote:'Participants were allocated to three groups: control, exercise (E), exercise plus education (EE).'},{start:110,quote:label}]
};
test('show two stated interventions and flag the unnamed control without mutating a snapshot',()=>{
 const before=JSON.stringify(profile);
 const result=trialReadout(profile);
 assert.equal(result.intervention.label,'exercise (E)、exercise plus education (EE)');
 assert.match(result.comparator.label,/control.*未说明/);
 assert.equal(result.outcomes.label,'主要结局 · Functional Rating Scale (FRS)');
 assert.equal(JSON.stringify(profile),before);
 for(const v of ['three groups: control, dose 1, dose 2, dose 3.', 'three groups: usual care, exercise, education.', 'three groups: control, X, X.', 'three groups: control, X, Y. Control received education.']){
  const p={...profile,passages:[{start:0,quote:v}]};
  assert.equal(trialReadout(p).intervention.label,'训练');
 }
 const unbound={...profile,comparator:{label:'未知',refs:[1]}};
 assert.equal(trialReadout(unbound).intervention.label,'训练');
});
test('clean only the grounded outcome example for its own citation',()=>{
 const original='可从已报告的结局入手，例如 Main measures The primary outcome measure was the Functional Rating Scale  FRS . 〔W3〕。';
 const msg={role:'assistant',meta:{sourceStatus:'snapshot',provenance:{webOutput:{review:{profileVersion:2,rows:[{id:'W3',profile}]}}}}};
 assert.equal(trialAnswer(msg,original),'可参考文献报告的主要结局 Functional Rating Scale (FRS)〔W3〕。');
 assert.equal(trialAnswer(msg,original.replace('W3','W1')),original.replace('W3','W1'));
 assert.equal(trialAnswer({...msg,role:'user'},original),original);
 assert.equal(trialAnswer({...msg,meta:{sourceStatus:'revoked'}},original),original);
});
