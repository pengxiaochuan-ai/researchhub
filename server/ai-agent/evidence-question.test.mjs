import test from 'node:test';
import assert from 'node:assert/strict';
import {researchQuestion} from './research-question.mjs';
import {routeSkillTask} from './skill-routing.mjs';
import {planLiteratureQuery} from './literature-query.mjs';

const question='针刺治疗失眠的随机对照试验证据如何？';
const route=(text,enabled=true)=>routeSkillTask({text,context:{kind:'hub'},researchReviewEnabled:true,smartSearchEnabled:true,researchDesignEnabled:true,networkIntent:{schema:'hub-network-intent.v1',enabled},asOf:'2026-12-29'});

test('smart search keeps the RCT design and dictionary concepts for evidence questions',()=>{
 for(const q of [question,'请问针刺干预失眠的 RCT 证据怎么样？','针刺治疗失眠的随机试验，现有证据怎样？','针刺治疗失眠的随机对照研究的证据如何？请列出来源。']){
  const r=route(q);
  assert.equal(r.scope,'public-web',q);
  assert.equal(r.anchorQuestion,q);
  assert.deepEqual(r.taskPlan.plan,researchQuestion('针刺治疗失眠的随机对照试验',{asOf:'2026-12-29'}));
 }
 const alt=route('近三年在PubMed查询电针治疗焦虑的随机对照试验，证据如何？列出3篇。').taskPlan.plan;
 assert.deepEqual(alt.indexes,['pubmed']);assert.deepEqual(alt.designs,['rct']);
 assert.equal(alt.limit,3);assert.equal(alt.date.start,'2023-12-29');
 assert.equal(alt.topic,'电针干预焦虑');
 const literature=planLiteratureQuery(question);
 assert.equal(literature.status,'ready');
 assert.equal(literature.pubmedQuery,planLiteratureQuery('针刺治疗失眠的随机对照试验').pubmedQuery);
 assert.match(literature.pubmedQuery,/randomized controlled trial\[Publication Type\]/);
});
test('evidence wording is not permission to ignore qualifications or send private data',()=>{
 assert.notEqual(route(question,false).scope,'public-web');
 for(const prefix of ['不要联网，','只查本领域，','排除老年人，','限双盲，','成人，','仅纳入假针对照，','根据上传的病历，','只纳入样本量超过100，','未知药物联合']){
  assert.notEqual(route(prefix+question).scope,'public-web',prefix);
 }
});

test('a verified trial list remains useful when the summary contains no supported comparison',async()=>{
 const {runResearchReview,assertReviewOutput}=await import('./research-review.mjs');
 const taskPlan=route(question).taskPlan;
 const paper={id:'MED-1',index:'europepmc',design:'rct',url:'https://example.org/trial',coverage:'abstract',title:'Acupuncture for insomnia',types:['Randomized Controlled Trial'],text:'Patients with insomnia were randomly assigned to acupuncture or sham acupuncture.'};
 const r=await runResearchReview({taskPlan,query:question,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,
  tokenBudget:12288,recordUsage:()=>{},search:async()=>({sources:[paper],receipts:[{index:'europepmc',design:'rct',status:'complete',returned:1,total:1}]}),
  synthesize:async()=>({text:'{"items":[]}',runtimeEvidence:{providerCalls:1}})});
 assert.match(r.text,/随机对照试验证据/);
 assert.match(r.text,/近三年/);
 assert.match(r.text,/不足以支持/);
 const review=assertReviewOutput(r.validation,{sources:r.sources,runtime:r.runtimeEvidence});
 assert.equal(review.rows.length,1);
 assert.equal(r.sources[0].url,paper.url);
 assert(review.rows[0].fields.some(f=>f.quote===paper.text));
});

test('retain adjacent records for inspection without synthesizing secondary insomnia outcomes or reviews',async()=>{
 const {runResearchReview,assertReviewOutput}=await import('./research-review.mjs');
 const paper={index:'europepmc',design:'rct',coverage:'abstract',types:['Randomized Controlled Trial']};
 const sources=[
  ['Acupuncture for insomnia','Participants were randomized to acupuncture or sham acupuncture.'],
  ['Acupuncture for back pain','Patients with back pain were recruited. Insomnia was a secondary outcome.'],
  ['Acupuncture for insomnia: a systematic review','Patients with insomnia were treated by acupuncture.'],
  ['Effects of acupuncture on sleep quality','Adults with chronic insomnia were randomized to acupuncture or sham acupuncture.'],
  ['Acupuncture for sleep quality','Insomnia Severity Index was a secondary outcome.'],
 ].map(([title,text],i)=>({...paper,title,text,id:'MED-'+i,url:'https://example.org/'+i}));
 for(const q of [question,question.replace('失眠','失眠症')]){
  const taskPlan=route(q).taskPlan;
  const r=await runResearchReview({taskPlan,query:q,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,
   tokenBudget:12288,recordUsage:()=>{},search:async()=>({sources,receipts:[{index:'europepmc',design:'rct',status:'complete',returned:5,total:5}]}),
   synthesize:async({text})=>{
    assert.deepEqual(JSON.parse(text).sources.map(s=>s.title).sort(),[sources[0].title,sources[3].title].sort());
    return {text:'{"items":[]}',runtimeEvidence:{providerCalls:1}};
   }});
  const review=assertReviewOutput(r.validation,{sources:r.sources,runtime:r.runtimeEvidence});
  assert.equal(review.rows.length,5);
  assert.equal(review.rows.filter(x=>x.indirect).length,3);
 }
});
