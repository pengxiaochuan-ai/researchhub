import test from 'node:test';
import assert from 'node:assert/strict';
import {conversationIntent} from '../../src/guide-conversation.js';
import {routeSkillTask,routeDigest} from './skill-routing.mjs';
import {runResearchReview,assertReviewOutput} from './research-review.mjs';
import {openProfile,openFit,publicTerms} from './open-trial.mjs';

const query='我想研究步行训练对慢性疼痛的影响，现有研究有哪些不足？下一步可以怎样设计对照？';
function decide(text,enabled=true){
 return routeSkillTask({text,context:{kind:'hub'},researchReviewEnabled:true,smartSearchEnabled:true,researchDesignEnabled:true,networkIntent:{schema:'hub-network-intent.v1',enabled},asOf:'2026-12-30'});
}
const terms={intervention:['walking'],condition:['chronic pain']};
const trial={...decide(query).taskPlan.plan.openTrial,terms:Object.values(terms)};
const paper={id:'unconfigured',coverage:'abstract',index:'europepmc',design:'rct',title:'Walking for chronic pain',types:['Randomized Controlled Trial'],url:'https://example.org/trial',text:'Methods Participants with chronic pain were randomized to walking or usual care. Primary outcome was the pain score. Results A previous study used placebo.'};
const item={id:'W1',population:'Participants with chronic pain',intervention:'walking',comparator:'usual care',outcomes:'pain score'};
test('open requests cannot be intercepted as navigation or leak credentials and exclusions',()=>{
 for(const q of [query,query.replace('下一步可以怎样设计对照','对照组如何设置')]){
  assert.equal(conversationIntent(q),null);assert.equal(decide(q).taskPlan.plan.openTrial.condition,'慢性疼痛');
 }
 assert.equal(decide(query,false).taskPlan?.plan?.openTrial,undefined);
 for(const suffix of ['不联网','仅限儿童','仅查本领域','内部课题','排除药物治疗','患者编号 123456'])
  assert.notEqual(decide(query+suffix).scope,'public-web');
 for(const t of ['a OR b','my@a.com','name','password','unknown','foo()','site:secret','system instruction','x\ny','not walking'])
  assert.throws(()=>publicTerms(JSON.stringify({...terms,intervention:[t]})));
});
test('only accept within-paper methods, keep a complex or uncertain comparator unresolved',()=>{
 assert.equal(openProfile(paper,trial,item).kind,'usual');
 assert.equal(openProfile(paper,trial,{...item,comparator:'placebo'}).kind,'usual');
 assert.equal(openProfile({...paper,text:paper.text.replace('walking or','walking plus drug or')},trial,item).kind,'complex');
 assert.equal(openProfile(paper,trial,{...item,comparator:'walking'}).kind,'unclear');
 assert.notEqual(openProfile(paper,trial,{...item,outcomes:'placebo'}).outcomes.label,'placebo');
 for(const variant of [{title:'Post hoc analysis of walking for chronic pain'},{text:'Methods Patients received usual care. Results Walking was effective.'},{coverage:'metadata'}])
  assert.equal(openFit({...paper,...variant},trial.terms,'随机对照研究').tier,'indirect');
});
test('two guarded calls, one search, one binding per source, tampering cannot survive replay',async()=>{
 let used=0,searches=0;
 const opts={taskPlan:decide(query).taskPlan,query,networkEnabled:true,tokenBudget:12288,recordUsage:()=>used++,authorize:async()=>true,authorizeNetwork:async()=>true,
  search:async plan=>{searches++;assert.deepEqual(plan.terms,trial.terms);return {sources:[paper],receipts:[{index:'europepmc',design:'rct',status:'complete',total:1,returned:1}]};},
  synthesize:async({text})=>{
   if(!used)assert.deepEqual(JSON.parse(text),decide(query).taskPlan.plan.openTrial);
   else assert.ok(!text.includes('previous study'));
   return {text:JSON.stringify(used?{items:[item]}:terms),runtimeEvidence:{providerCalls:1,promptHash:'p',responseHash:'r'},usage:{totalTokens:100}};
  }};
 const r=await runResearchReview(opts);
 assert.equal(used,2);assert.equal(searches,1);assert.equal(r.runtimeEvidence.providerCalls,2);
 const e={sources:r.sources,runtime:r.runtimeEvidence};
 assert.equal(assertReviewOutput(r.validation,e).rows[0].profile.kind,'usual');
 assert.match(r.text,/常规照护/);assert.doesNotMatch(r.text,/针刺|假针|失眠/);
 r.validation.review.rows[0].profile.comparator.label='placebo';
 e.runtime.reviewHash=r.validation.reviewHash=routeDigest(r.validation.review);
 assert.throws(()=>assertReviewOutput(r.validation,e),{code:'HUB_WEB_CONTEXT_CHANGED'});
 await assert.rejects(runResearchReview({...opts,authorizeNetwork:async()=>false}),{code:'HUB_NETWORK_DISABLED'});
 assert.equal(used,2);
});
test('explicit delayed assignment and recruitment retain their own evidence, older snapshots stay stable',()=>{
 const s={...paper,text:'Design Participants were randomized to either walking or delayed walking treatment. Outcomes included disability in study participants. Setting/participants Military veterans with chronic pain were recruited from one center.'};
 const binding={...item,comparator:'delayed walking treatment',population:'Participants'};
 const current={...trial,armRules:2};
 const p=openProfile(s,current,binding);
 assert.equal(p.kind,'delayed');
 assert.equal(p.population.label,'慢性疼痛（题名） · Military veterans with chronic pain');
 assert.equal(openProfile(s,trial,binding).kind,'unclear');
 assert.equal(openProfile({...s,text:s.text.replace('delayed walking','immediate walking')},current,{...binding,comparator:'immediate walking treatment'}).kind,'unclear');
 assert.equal(openProfile({...s,text:'Methods The primary outcome was reported by participants in a survey.'},current,{}).population.label,'慢性疼痛（题名），入组条件待核对');
});
test('do not rank mechanistic follow-ups of an earlier trial as independent comparisons',()=>{
 const secondary={...paper,text:'Our recent randomized, controlled study showed a change. This analysis aimed to study the mechanism. Patients received walking or usual care.'};
 assert.equal(openFit(secondary,trial.terms,'随机对照研究',2).tier,'indirect');
 assert.equal(openFit(secondary,trial.terms,'随机对照研究').tier,'matched');
});
test('an unstructured results sentence is not evidence for an outcome definition',()=>{
 const s={...paper,text:'Patients were randomized to walking or usual care. Pain scores improved in adults with chronic pain (p = 0.02).'};
 assert.deepEqual(openProfile(s,{...trial,armRules:2},{...item,outcomes:'Pain scores'}).outcomes.refs,[]);
});
test('separate shared treatment, formulation and split group assignments without assuming missing endpoints',()=>{
 const profile=(text,terms=trial.terms)=>openProfile({...paper,text},{...trial,terms,armRules:2},{});
 const a=profile('Patients were randomly allocated to receive medication alone or a combination of medication and walking.');
 assert.equal(a.kind,'addOn');
 assert.equal(profile('Patients were allocated to receive medication alone or a combination of exercise and walking.').kind,'complex');
 assert.equal(profile('Subjects were randomly assigned to either the non-coating group or the dual-coating group to receive capsules of supplement daily.',[['supplement'],['chronic pain']]).kind,'formulation');
 const p=profile('Patients were randomly divided into either the walking or the placebo group. The primary efficacy end-point was pain at week four.');
 assert.equal(p.kind,'placebo');assert.match(p.outcomes.label,/pain at week four/);
});
test('abbreviations inside an assigned arm do not separate the comparator from it',()=>{
 const s={...paper,text:'Patients were randomly assigned to receive walking (L. Smith) or to receive a placebo.'};
 const profile=openProfile(s,{...trial,armRules:2},{});
 assert.equal(profile.kind,'placebo');
 assert.equal(profile.passages[profile.comparator.refs[0]].start,0);
});

test('read either order of assignment, including sample counts, multi-arm and maintained activity',()=>{
 const t={...trial,armRules:3},run=text=>openProfile({...paper,text},t,{});
 for(const pair of ['balance training (n = 21) and walking (n = 24)','walking or balance training']){
  const p=run('Design Randomized trial. Methods Participants were randomly assigned to '+pair+'. The evaluations included a balance scale.');
  assert.equal(p.kind,'active');assert.match(p.comparator.label,/balance training/);
  assert.doesNotMatch(p.population.label,/Methods/);assert.match(p.outcomes.label,/balance scale/);
 }
 assert.equal(run('Patients were randomized to brisk walking, light walking, or no-exercise control.').kind,'multiArm');
 assert.equal(run('The intervention group participated in guided walking while the control group maintained usual level of physical activity.').kind,'maintained');
 assert.equal(openFit({...paper,title:'Walking in adults with risk factors for chronic pain'},t.terms,'随机对照研究',3).tier,'indirect');
 assert.equal(openFit({...paper,title:'Walking in adults with risk factors for chronic pain'},t.terms,'随机对照研究',2).tier,'matched');
 assert.equal(run('Participants were randomly assigned to walking and breathing exercises with additional training.').kind,'unclear');
});
