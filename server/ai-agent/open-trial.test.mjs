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
