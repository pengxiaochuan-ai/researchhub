import test from 'node:test';
import assert from 'node:assert/strict';
import {researchQuestion} from './research-question.mjs';
import {routeSkillTask,routeDigest} from './skill-routing.mjs';
import {runResearchReview,assertReviewOutput} from './research-review.mjs';
import {trialEvidenceProfile} from './trial-evidence.mjs';

const query='我想研究针刺对失眠的影响，现有研究有哪些不足？下一步可以怎样设计对照？';
const decide=(text,enabled=true)=>routeSkillTask({text,context:{kind:'hub'},researchReviewEnabled:true,
 smartSearchEnabled:true,researchDesignEnabled:true,networkIntent:{schema:'hub-network-intent.v1',enabled},asOf:'2026-12-30'});

test('separate research gaps and control design from eligibility without leaking the question',()=>{
 for(const q of [query,'针刺治疗失眠，现有证据有何局限？如何选择对照组？','我想研究针刺对失眠的影响，研究有哪些不足？对照组应该如何设置？']){
  const {scope,taskPlan}=decide(q);
  assert.equal(scope,'public-web');
  assert.equal(taskPlan.plan.controlDesign,true);
  assert.deepEqual(taskPlan.plan.terms,[['acupuncture','acupuncture needling'],['insomnia']]);
  assert.deepEqual(taskPlan.plan.designs,['rct']);
 }
 const gaps=researchQuestion('我想研究针刺对失眠的影响，现有研究有哪些不足？');
 assert.equal(gaps.topic,'针刺干预失眠');
 assert.ok(!gaps.controlDesign);
 const dated=researchQuestion('近三年针刺治疗失眠，现有研究有哪些不足？下一步怎样设置对照？',{asOf:'2026-12-30'});
 assert.ok(dated.date.start.startsWith('2023'));
 for(const q of [query+'仅纳入成人',query+'排除卒中',query+'限假针',query+'仅限单药',query+'受试者编号 ABC',query+'不要联网'])
  assert.notEqual(decide(q).scope,'public-web');
 assert.notEqual(decide(query,false).scope,'public-web');
});
const paper=text=>({id:'one',index:'europepmc',title:'Acupuncture for chronic insomnia',coverage:'abstract',url:'https://example.org/paper',design:'rct',types:['Randomized Controlled Trial'],text});
const clinical=paper('Methods Patients with chronic insomnia were randomized to the acupuncture group and medication group. The medication group received estazolam. PSQI scores were evaluated. Results Previous trials used sham acupuncture. Conclusion Results require confirmation.');
test('questions of treatment strategy, add-on effect and sham use distinct arms',()=>{
 const example=trialEvidenceProfile(clinical);
 assert.equal(example.kind,'drug');
 assert.match(example.outcomes.label,/PSQI/);
 assert.equal(example.comparator.label,'艾司唑仑');
 const addon=trialEvidenceProfile(paper('Methods Patients with insomnia were randomized into two groups. The control group received estazolam. Based on the treatment in the control group, the study group received acupuncture treatment.'));
 assert.equal(addon.kind,'add');
 assert.equal(addon.intervention.label,'艾司唑仑＋针刺');
 assert.deepEqual(addon.outcomes.refs,[]);
 const sham=trialEvidenceProfile(paper('Methods Patients with insomnia and healthy controls were recruited. Patients were randomly assigned to real and sham acupuncture groups. PSQI scores were assessed.'));
 assert.equal(sham.kind,'sham');assert.equal(sham.comparator.label,'假针刺');assert.match(sham.population.label,/参照/);
 for(const text of ['Methods Patients with insomnia were randomized. Results Sham acupuncture was effective.',
  'Methods Patients with insomnia were not randomized to real and sham acupuncture groups.',
  'Methods Patients with insomnia were randomly assigned to real and sham acupuncture groups and a third arm of usual care.',
  'Methods Patients with insomnia were randomized to the acupuncture group and medication group. The medication group received estazolam and lorazepam.',
  'Methods Patients with insomnia were randomly assigned to real and sham acupuncture groups'])
  assert.equal(trialEvidenceProfile(paper(text)),undefined);
 assert.equal(trialEvidenceProfile({...clinical,coverage:'metadata'}),undefined);
});
test('verify original field bindings even when all review digests are recomputed',async()=>{
 const r=await runResearchReview({taskPlan:decide(query).taskPlan,query,networkEnabled:true,
  authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,recordUsage:()=>{},
  search:async()=>({sources:[clinical],receipts:[{status:'complete',returned:1,total:1,index:'europepmc',design:'rct'}]}),
  synthesize:async()=>({text:'{"items":[]}',runtimeEvidence:{}})});
 const evidence={sources:r.sources,runtime:r.runtimeEvidence};
 const view=assertReviewOutput(r.validation,evidence);
 assert.match(r.text,/下一步怎样设计对照/);
 assert.match(r.text,/药物对照.*W1/);
 assert.equal(r.validation.status,'partial');
 for(const {start,quote} of view.rows[0].profile.passages)
  assert.equal(start===-1?clinical.title:clinical.text.slice(start,start+quote.length),quote);
 const changed=structuredClone(r.validation);
 changed.review.rows[0].profile.comparator.label='假针';
 evidence.runtime.reviewHash=changed.reviewHash=routeDigest(changed.review);
 assert.throws(()=>assertReviewOutput(changed,evidence),{code:'HUB_WEB_CONTEXT_CHANGED'});
});
