import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewOffers,reviewRoute} from './research-review-route.mjs';
import {routeSkillTask} from './skill-routing.mjs';

const question='最新的针灸 领域 关于治疗抑郁症有那些方案';
const limited='只查 PubMed 中近两年针灸治疗抑郁症的5篇随机对照试验';
const asOf='2026-12-22';
const intent=enabled=>({schema:'hub-network-intent.v1',enabled});
const route=(text,previous,enabled=true)=>reviewRoute({text,previous,asOf,networkIntent:intent(enabled),skillKey:'search'});
const parent=text=>({...route(text),jobId:'verified-job'});
const answer=review=>({role:'assistant',meta:{sourceStatus:'snapshot',provenance:{webOutput:{review}}}});
const first=text=>({id:'original',role:'user',content:text,meta:{hubCommand:{networkIntent:intent(true)}}});
const offer=(content,before=[])=>reviewOffers([...before,{id:'follow',role:'user',content}],[{userMessageId:'follow',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}]).get('follow');
const history=text=>[first(text),answer(parent(text).taskPlan.plan)];

test('A19 date-only changes require a verified parent and preserve its exact scope in routing and the one-shot offer',()=>{
 for(const original of [question,limited]){
  const p=parent(original);
  for(const text of ['扩大到近三年','再查近三年','扩大到三年','继续检索近三年','最近三年还有哪些值得研究的方向？']){
   const actual=route(text,p);
   assert.equal(actual?.scope,'public-web',text);
   assert.equal(actual.previousJobId,p.jobId);
   assert.equal(actual.taskPlan.expand,true);
   const expected={...p.taskPlan.plan,date:{start:'2023-12-22',end:asOf}};
   assert.deepEqual(actual.taskPlan.plan,expected);
   const next=offer(text,history(original));
   assert.deepEqual(next?.indexes,expected.indexes,text);
   assert.deepEqual(next.designs,expected.designs);
   assert.equal(next.limit,expected.limit);
   assert.deepEqual(route(next.command,p)?.taskPlan?.plan,expected);
   assert.equal(offer(text),undefined);
   assert.notEqual(route(text,p,false)?.scope,'public-web');
  }
 }
});

test('A19 explicit complete topics are understood without a parent; a shorter date range is not expansion',()=>{
 for(const text of ['扩大到近三年，继续检索针灸治疗抑郁症的研究','继续检索近三年的针灸治疗抑郁症方案']){
  assert.deepEqual(route(text)?.taskPlan?.plan,{...parent(question).taskPlan.plan,date:{start:'2023-12-22',end:asOf}});
  assert.equal(offer(text)?.topic,'针灸干预抑郁症');
 }
 const p=parent(limited),changed=route('再查近一年',p);
 assert.equal(changed?.taskPlan?.expand,false);
 assert.equal(changed.previousJobId,p.jobId);
 assert.deepEqual(changed.taskPlan.plan,{...p.taskPlan.plan,date:{start:'2025-12-22',end:asOf}});
 assert.equal(offer('再查近一年',history(limited))?.expanded,undefined);
});

test('A19 no generic web fallback, stale evidence, ambiguous selection or widening on unsupported filters',()=>{
 const p=parent(question);
 for(const text of ['再查近三年','继续检索近三年','扩大到近三年']){
  assert.equal(offer(text,[first(question)]),undefined);
  assert.equal(offer(text,[...history(question),{role:'assistant',meta:{sourceStatus:'restricted'}}]),undefined);
  assert.notEqual(routeSkillTask({text,context:{kind:'hub'},networkIntent:intent(true),smartSearchEnabled:true,researchReviewEnabled:true,asOf}).scope,'public-web');
 }
 for(const text of ['再查近三年，仅看成人','继续检索近三年的儿童研究','扩大到近三年，不含电针','不要再查近三年','扩大到近三年或近两年','再查近三年，限5篇','再查近三年，排除联合用药','扩大到近三年，姓名张某','不要联网，再查近三年','只查本库，继续检索近三年','再查近三年，含我的研究数据']){
  assert.notEqual(route(text,p)?.scope,'public-web',text);
  assert.equal(offer(text,history(question)),undefined,text);
 }
});

test('A19 an unverified or mismatched question cannot seed an offer and a consumed offer stays hidden',()=>{
 const follow='再查近三年',p=parent(limited);
 const snapshot=answer({topic:p.taskPlan.plan.topic,date:p.taskPlan.plan.date});
 for(const content of ['只查本库，'+limited,'我的病历，'+limited,'仅纳入成人，'+limited,'针灸治疗失眠']){
  assert.equal(offer(follow,[first(content),snapshot]),undefined,content);
 }
 const frozen=answer({...p.taskPlan.plan,frozen:true});
 const inherited=offer(follow,[first(limited),snapshot,first('其中哪些是随机试验？'),frozen]);
 assert.deepEqual(inherited.indexes,['pubmed']);
 assert.equal(inherited.limit,5);
 const pending={role:'user',id:'follow',content:follow};
 const jobs=[{userMessageId:'follow',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}];
 assert.equal(reviewOffers([...history(limited),pending,first(follow)],jobs).size,0);
 assert.equal(reviewOffers([...history(limited),pending,answer({topic:'针灸干预失眠'})],jobs).size,0);
});

test('A19 a restated topic keeps omitted filters, honors explicitly changed fields and leaves new topics independent',()=>{
 const p=parent(limited),expected={...p.taskPlan.plan,date:{start:'2023-12-22',end:asOf}};
 for(const text of ['扩大到近三年，继续检索针灸治疗抑郁症的研究','继续检索近三年的针灸治疗抑郁症方案','继续检索近三年 PubMed 中针灸治疗抑郁症的5篇随机对照试验']){
  const next=route(text,p);
  assert.deepEqual(next.taskPlan.plan,expected,text);
  assert.equal(next.previousJobId,p.jobId);
  const previous=history(limited),offered=offer(text,previous);
  assert.deepEqual(offered.indexes,expected.indexes);
  assert.deepEqual(offered.designs,expected.designs);
  assert.equal(offered.limit,5);
  assert.deepEqual(route(offered.command,p).taskPlan.plan,expected);
  const pending={id:'follow',role:'user',content:text};
  const jobs=[{userMessageId:'follow',status:'completed'}];
  assert.equal(reviewOffers([...previous,pending],jobs).size,1);
  assert.equal(reviewOffers([...previous,pending,first(offered.command)],jobs).size,0);
 }
 assert.deepEqual(route('继续检索近三年针灸治疗抑郁症的3篇论文',p).taskPlan.plan,{...expected,limit:3});
 assert.deepEqual(route('继续检索近三年针灸治疗抑郁症的系统综述',p).taskPlan.plan,{...expected,designs:['systematic-review']});
 assert.deepEqual(route('继续检索近三年 Europe PMC 中针灸治疗抑郁症的论文',p).taskPlan.plan,{...expected,indexes:['europepmc']});
 const switched='继续检索近三年的电针治疗失眠研究';
 assert.deepEqual(route(switched,p),route(switched));
 assert.deepEqual(route(question,p),route(question));
});
