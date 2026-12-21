import test from'node:test';import assert from'node:assert/strict';import{compileAgentQuestion}from'./agent-question-plan.mjs';
const dictionary={version:'synthetic',terms:[{id:1,zh:'针灸',en:['acupuncture'],enabled:true},{id:2,zh:'情志病',en:['emotional disorder'],enabled:true},{id:3,zh:'抑郁',en:['depression'],enabled:true}]};
const question=topic=>'请梳理针灸干预'+topic+'研究常见的研究设计，并列出可回看的资料来源';
test('research design task words are separated from recognized topic, preserving the original question',()=>{const q=question('情志病'),p=compileAgentQuestion(q,dictionary);assert.equal(p.mode,'mapped');assert.deepEqual(p.conceptGroups.map(g=>g.id),[1,2]);assert.equal(p.originalQuery,q);assert.equal(p.agentTaskPlan.topicQuery,'针灸 情志病');});
test('unknown diseases, typo, constraints and negations are never silently dropped or corrected',()=>{for(const topic of ['情志并','未知病证','非抑郁','抑郁且不包括情志病','情志病2024年以后','仅儿童情志病']){const q=question(topic),p=compileAgentQuestion(q,dictionary);assert.equal(p.mode,'literal',topic);assert.deepEqual(p.appliedTerms,[q]);assert.equal(p.agentTaskPlan,undefined);}});
test('ordinary catalogue-style agent queries and unrelated instructions retain original semantics',()=>{assert.equal(compileAgentQuestion('针灸 抑郁',dictionary).mode,'mapped');for(const q of ['不要列出来源，只说针灸情志病有效','请总结针灸情志病，不包括抑郁'])assert.equal(compileAgentQuestion(q,dictionary).mode,'literal');});
test('actual Agent entry supports the corrected natural question while E01 remains conservative',async()=>{const{prepareAgentHubQuery,prepareHubQuery}=await import('./search-projection.mjs');const q=question('情志病');assert.equal(prepareAgentHubQuery(q).mode,'mapped');assert.equal(prepareHubQuery(q).mode,'literal');});
test('overview tasks require every topic, preserve exact disease and leave catalogue semantics alone',async()=>{
 const {prepareAgentHubQuery,prepareHubQuery,matchesHubQuery}=await import('./search-projection.mjs');
 const q='请根据本领域资料，简要说明针灸与抑郁症研究关注的问题，指出哪些结论仍缺少依据，并标出可核对的来源。';
 const plan=prepareAgentHubQuery(q);
 assert.equal(plan.originalQuery,q);assert.equal(plan.mode,'mapped');assert.equal(prepareHubQuery(q).mode,'literal');
 assert.equal(plan.conceptGroups.length,2);assert.deepEqual(plan.conceptGroups[1].terms,['抑郁症']);
 assert(matchesHubQuery(plan,['针灸研究','抑郁症']));assert(!matchesHubQuery(plan,['针灸研究','抑郁情绪']));assert(!matchesHubQuery(plan,['抑郁症']));
 assert.equal(prepareAgentHubQuery('请概述针灸与抑郁的研究进展，列出来源').mode,'mapped');
 for(const topic of ['情志并','非抑郁症','不包括抑郁症','2024年针灸','仅儿童抑郁症','针灸或抑郁症']){
  const question=q.replace('针灸与抑郁症',topic);
  assert.deepEqual(prepareAgentHubQuery(question).appliedTerms,[question]);
 }
});

test('R01 conversational variants retain the actual disease and intervention and avoid catalogue changes',async()=>{
 const {prepareAgentHubQuery,prepareHubQuery,matchesHubQuery}=await import('./search-projection.mjs');
 const q='最新的针灸 领域 关于治疗抑郁症有那些方案';
 const queries=[q,q.replaceAll(' ',''),q.replace('那些','哪些'),'针灸治疗抑郁症有哪些方案','针灸 抑郁症','帮我看看'+q,'仅限本领域，'+q];
 for(const query of queries){
  const p=prepareAgentHubQuery(query);
  assert.equal(p.mode,'mapped',query);
  assert.equal(p.originalQuery,query);
  assert.equal(p.agentTaskPlan.task,'research_topic_review');
  assert.equal(p.conceptGroups.length,2);
  assert.equal(prepareHubQuery(query).mode,'literal');
  assert(matchesHubQuery(p,['针灸治疗抑郁症的随机对照研究']));
  assert(matchesHubQuery(p,['Acupuncture for depression: a randomized trial']));
  assert(matchesHubQuery(p,['电针干预抑郁症的观察']));
  assert(!matchesHubQuery(p,['抑郁症患者情绪研究']));
  assert(!matchesHubQuery(p,['针灸治疗失眠']));
  assert(!matchesHubQuery(p,['针灸治疗抑郁情绪']));
 }
});

test('V03 local scope identifies unsupported time checks, and never drops unknown conditions',async()=>{
 const {prepareAgentHubQuery}=await import('./search-projection.mjs');
 const dated=prepareAgentHubQuery('查询2025年针灸治疗抑郁症的随机对照试验');
 assert.deepEqual(dated.agentTaskPlan.date,{start:'2025-01-01',end:'2025-12-31'});
 assert.deepEqual(dated.agentTaskPlan.designs,['rct']);
 assert.match(dated.warning,/日期/);
 for(const text of ['只纳入成人','排除联合用药','仅儿童','不含针灸','不包括抑郁症','未知病','非抑郁症','停用词','狂越']){
  const query='针灸治疗抑郁症有哪些方案，'+text;
  assert.deepEqual(prepareAgentHubQuery(query).appliedTerms,[query],query);
 }
 const disabled={...dictionary,terms:dictionary.terms.map(t=>({...t,enabled:t.zh!=='抑郁'}))};
 assert.equal(compileAgentQuestion('针灸治疗抑郁症有哪些方案',disabled).mode,'literal');
});
