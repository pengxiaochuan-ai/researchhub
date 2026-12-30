import test from 'node:test';
import assert from 'node:assert/strict';
import {researchQuestion} from './research-question.mjs';
import {reviewOffers} from './research-review-route.mjs';
import {routeSkillTask} from './skill-routing.mjs';
import {runResearchReview,assertReviewOutput,selectPapers} from './research-review.mjs';

const question='电针治疗抑郁症有哪些高质量随机对照试验？请简要列出并注明来源。';
const route=(text,enabled)=>routeSkillTask({text,context:{kind:'hub'},researchReviewEnabled:true,smartSearchEnabled:true,researchDesignEnabled:true,networkIntent:{schema:'hub-network-intent.v1',enabled},asOf:'2026-12-28'});
const offer=content=>reviewOffers([{role:'user',id:'m',content}],[{userMessageId:'m',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}]).get('m');

test('trial quality and source requests survive parsing, with one-shot recovery for old empty turns',()=>{
 for(const q of [question,'请列出电针干预抑郁症的高质量 RCT 并标明出处']){
  assert.notEqual(route(q,false).scope,'public-web');
  const decision=route(q,true);
  assert.equal(decision.scope,'public-web');
  const {plan}=decision.taskPlan;
  assert.equal(plan.trialQuality,true);
  assert.deepEqual(plan.designs,['rct']);
  assert.deepEqual(plan.terms,[['electroacupuncture','electro-acupuncture'],['depression','depressive disorder']]);
  assert.equal(offer(q).command,q);
 }
 assert.equal(researchQuestion(question).limit,5);
 assert.equal(researchQuestion(question.replace('列出','列出3篇')).limit,3);
 assert.equal(researchQuestion(question.replace('高质量','')).trialQuality,undefined);
});
test('cannot broaden privacy, population, exclusion or quality restrictions',()=>{
 for(const prefix of ['仅查本领域，','不要联网，','根据上传的病历，','私有资料，','成人，','排除孕妇，','只纳入双盲，','限低偏倚风险，']){
  const q=prefix+question;
  assert.ok(!researchQuestion(q)?.terms,prefix);
  assert.notEqual(route(q,true).scope,'public-web',prefix);
  assert.equal(offer(q),undefined,prefix);
 }
});
const quote='Participants were assigned to electroacupuncture or sham acupuncture.';
const good={title:'Electroacupuncture for major depressive disorder',types:['Randomized Controlled Trial'],text:quote,coverage:'abstract',index:'europepmc'};
const papers=[{title:'Electroacupuncture in pain',text:'Depression rating scale.'},{title:'Electroacupuncture for liver depression'},
 {title:'Sham electroacupuncture for depression',text:'Patients received sham electroacupuncture.'},
 {types:['Review']},{types:['Randomized Controlled Trial','Retracted Publication']},{types:[]},
 {title:'Study protocol: Electroacupuncture for depression'},{coverage:'metadata'},{}]
 .map((row,i)=>({...good,...row,id:'r'+i,url:'https://example.org/'+i}));
test('screen before truncation, quote checked sources, preserve quality uncertainty and replay',async()=>{
 const taskPlan=route(question,true).taskPlan;
 assert.deepEqual(selectPapers(papers,{...taskPlan.plan,limit:1}).sources.map(s=>s.recordId),['r8']);
 let calls=0;
 const run=sources=>runResearchReview({taskPlan,query:question,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,
  recordUsage:()=>{},tokenBudget:12288,search:async()=>({sources,receipts:[{index:'europepmc',status:'complete',returned:sources.length,total:sources.length}]}),
  synthesize:async({text})=>{
   calls++;
   assert.equal(JSON.parse(text).sources.length,1);
   return {text:JSON.stringify({items:[{id:'W1',key:'S1',summary:'比较电针与假针对照。'}]}),runtimeEvidence:{providerCalls:1}};
  }});
 await assert.rejects(run(papers.slice(0,-1)),{code:'RESEARCH_NO_ABSTRACT'});
 assert.equal(calls,0);
 const r=await run(papers);
 assert.equal(calls,1);
 assert.match(r.text,/不能确认高质量/);
 assert.match(r.text,/〔W1〕.*摘要提及假针对照/);
 const review=assertReviewOutput(r.validation,{sources:r.sources,runtime:r.runtimeEvidence});
 assert.equal(review.rows[0].quote,quote);
});

test('require an exact per-paper sentence key, reject unsupported ratings and separate secondary outcomes',async()=>{
 const taskPlan=route(question,true).taskPlan;
 const text='Patients were randomly allocated into EA and sham EA groups.';
 const paper={...papers.at(-1),text};
 for(const row of [{title:'Electroacupuncture in anxiety and depression in addicts'},
  {title:'Electroacupuncture for disease combined with depression'},
  {title:'Electroacupuncture for insomnia in patients with depression'},
  {text:'People with mild depressive symptoms were recruited. '+text}]){
  assert.equal(selectPapers([{...paper,...row}],taskPlan.plan).sources.length,0);
 }
 const compare=async(key,summary)=>{
  const r=await runResearchReview({taskPlan,query:question,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,
   tokenBudget:12288,recordUsage:()=>{},search:async()=>({sources:[paper],receipts:[{index:'europepmc',status:'complete',returned:1,total:1}]}),
   synthesize:async()=>({text:JSON.stringify({items:[{id:'W1',key,quote:text,summary}]}),runtimeEvidence:{providerCalls:1}})});
  return assertReviewOutput(r.validation,{sources:r.sources,runtime:r.runtimeEvidence}).rows[0];
 };
 assert.equal((await compare('S1','电针与假电针')).quote,text);
 assert.equal((await compare('S2','电针与假电针')).summary,undefined);
 assert.equal((await compare('S1','高质量研究，电针与假电针')).summary,undefined);
 assert.equal((await compare('S1','电针与手针')).summary,undefined);
});

test('compact trial rows bind the exact sentence, preserve the legacy policy and reject unsupported claims',async()=>{
 const taskPlan=route(question,true).taskPlan;
 const run=items=>runResearchReview({taskPlan,query:question,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,
  recordUsage:()=>{},tokenBudget:12288,search:async()=>({sources:papers,receipts:[{index:'europepmc',status:'complete',returned:papers.length,total:papers.length}]}),
  synthesize:async({instruction})=>{
   assert.match(instruction,/\["W1","S1"/);
   return {text:JSON.stringify({items}),runtimeEvidence:{providerCalls:1}};
  }});
 const r=await run([['W1','S1','比较电针与假针对照。']]);
 const evidence={sources:r.sources,runtime:r.runtimeEvidence};
 assert.equal(assertReviewOutput(r.validation,evidence).rows[0].quote,quote);
 assert.equal(assertReviewOutput({...r.validation,policy:'12cbdeb892908d71221522b7a6cece7d1fc5bf19a4c0cc01c6c7c2417227a9fc'},evidence).rows[0].quote,quote);
 for(const row of [['W1','S1','高质量试验，有效。'],['W1','S2','比较电针与假针对照。'],['W2','S1','比较电针与假针对照。'],['W1','S1','比较电针与假针对照。','extra']]){
  const out=await run([row]);
  assert.ok(!out.validation.review.rows[0].summary);
 }
});

test('do not transfer electricity from the treatment to a plain placebo control',async()=>{
 const taskPlan=route(question,true).taskPlan;
 for(const [arm,summary,expected] of [
  ['placebo acupuncture','电针联合标准用药与标准治疗加安慰针假电针对照','电针联合标准用药与标准治疗加安慰针对照'],
  ['sham acupuncture','电针联合用药与假电针对照','电针联合用药与假针对照'],
  ['sham electroacupuncture','电针联合用药与假电针对照','电针联合用药与假电针对照'],
  ['usual care','电针联合用药与假电针对照',undefined],
  ['placebo acupuncture','电针与假电针对照',undefined]
 ]){
  const text='Participants were assigned to electroacupuncture combined with medication or standard care with '+arm+'.';
  const paper={...papers.at(-1),text};
  const r=await runResearchReview({taskPlan,query:question,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,recordUsage:()=>{},
    search:async()=>({sources:[paper],receipts:[{index:'europepmc',status:'complete',returned:1,total:1}]}),
    synthesize:async()=>({text:JSON.stringify({items:[['W1','S1',summary]]}),runtimeEvidence:{providerCalls:1}})});
  const row=assertReviewOutput(r.validation,{sources:r.sources,runtime:r.runtimeEvidence}).rows[0];
  assert.equal(row.summary,expected);
  if(expected)assert.equal(row.quote,text);
 }
});
