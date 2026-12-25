import test from 'node:test';
import assert from 'node:assert/strict';
import {runResearchReview,assertReviewOutput} from './research-review.mjs';
import {createSmartSearchSession} from './smart-search-session.mjs';
import {SMART_POLICY_HASH as policyHash} from './smart-search-contract.mjs';
import {routeSkillTask,routeDigest} from './skill-routing.mjs';
import {acceptInterpretationOutput} from './interpretation-output.mjs';
import {buildSnapshotPack} from './interpretation-evidence.mjs';
import {literatureSynthesisInput} from './literature-session.mjs';

const question='基于原集合生成小型叙述性综述，保留方向不一致的研究';
const selected=[
 {id:'P1',title:'First report',abstract:'The trial is registered as NCT01020304. The group improved more than the comparison group.'},
 {id:'P2',title:'Follow-up',abstract:'The primary outcome showed no significant difference between groups. Registered trial NCT01020304.'}
].map((s,i)=>{const item={...s,pmid:String(123+i),kind:'pubmed-live'};return {...item,pack:buildSnapshotPack(item)}});
const retrieval={jobId:'original',hash:'owned',selected};
const route=(text,q={})=>routeSkillTask({text,context:{kind:'hub'},interpretationEnabled:true,smartSearchEnabled:true,researchReviewEnabled:true,
 networkIntent:{schema:'hub-network-intent.v1',enabled:false},retrieval,...q});
const evidence={plan:route(question).taskPlan,hash:'fixed',selected};
const proposal=()=>({items:[{id:'P2',key:'P2.1',summary:'主要结局未见显著组间差异。'},{id:'P1',key:'P1.2',summary:'研究组比对照组改善更多。'}],comparison:'报告结果不一致，需核对评估时点和主要结局是否可比。'});
const accept=v=>acceptInterpretationOutput(JSON.stringify(v),evidence);

test('03.4 narrative wording binds the original authorized selection without search or silent truncation',()=>{
 for(const q of [question,'用上述两篇论文写文献综述','根据这批文献做一个叙述性综述','把刚才的论文整理成一篇综述','请对第一篇和第二篇做小综述']){
  const d=route(q);assert.equal(d.mode,'hub-literature-interpretation',q);assert.deepEqual(d.taskPlan.selectedIds,['P1','P2']);
  assert.deepEqual(d.requiredTools,['hub_fixed_interpretation_evidence']);
 }
 for(const r of [undefined,{...retrieval,selected:selected.slice(0,1)},{...retrieval,selected:[...selected,{id:'P3'},{id:'P4'}]}])
  assert.equal(route(question,{retrieval:r}).status,'clarify');
 assert.notEqual(route('帮我检索近一年相关综述').mode,'hub-literature-interpretation');
 assert.notEqual(route('解读第二篇系统综述的局限').taskPlan?.narrative,true);
});
test('03.4 each claim is anchored to its own complete sentence and shared registry identifiers are warnings only',()=>{
 const input=JSON.parse(literatureSynthesisInput({query:question,literature:evidence}));
 assert.equal(input.sources[0].choices[1].key,'P1.2');
 const x=accept(proposal());assert.match(x.text,/未见显著组间差异。.*〔P2〕/);
 assert.match(x.text,/The primary outcome showed no significant difference/);
 assert.match(x.text,/NCT01020304/);assert.match(x.text,/样本重叠/);assert.match(x.text,/未分级/);
 const n=x.validation.narrative;assert.deepEqual(n.items.map(i=>i.id),['P1','P2']);
 for(const c of n.items){const f=selected.find(s=>s.id===c.id).pack.fragments[0];assert.equal(f.text.slice(c.start,c.end),c.quote);}
 assert.deepEqual(acceptInterpretationOutput(JSON.stringify(proposal()),evidence,{policy:x.validation.schema}),x);
});
test('03.4 missing reports, repeated references, swapped evidence, invented numbers, polarity inversion and unsupported grades stop delivery',()=>{
 for(const edit of [
  v=>v.items.pop(),v=>v.items[1]=v.items[0],v=>v.items[0].key='P1.2',v=>v.items[0].key='P2.42',
  v=>v.items[0].summary='主要结局显著优于对照。',v=>v.items[0].summary='改善幅度为五成。',
  v=>v.comparison='证据等级为高。',v=>v.comparison='主要结局均显著优于对照。',v=>v.comparison='结论不一致。样本独立。'
 ]){const v=proposal();edit(v);assert.throws(()=>accept(v));}
});

const parent={...route('最新的针灸领域关于治疗抑郁症有那些方案',{networkIntent:{schema:'hub-network-intent.v1',enabled:true}}),jobId:'previous'};
const webSources=selected.map((s,i)=>({id:'W'+(i+1),title:s.title,coverage:'abstract',text:s.abstract,url:'https://example.org/'+i}));
webSources.push({id:'W3',title:'Protocol',coverage:'metadata',text:'Protocol',url:'https://example.org/3'});
const web=extra=>({taskPlan:route(question,{previous:parent}).taskPlan,networkEnabled:false,query:question,sources:webSources,previous:{selectedIds:['W1','W2','W3']},
 authorize:async()=>true,authorizeNetwork:async()=>assert.fail('unexpected search'),search:async()=>assert.fail('unexpected search'),
 synthesize:async({text})=>{
  assert(!text.includes('Protocol'));assert(!text.includes('原集合'));
  return {text:JSON.stringify(proposal()).replaceAll('P','W'),runtimeEvidence:{runtime:'hub-opencode'}};
 },recordUsage:()=>{},tokenBudget:12288,...extra});
test('03.4 research follow-up reads the original snapshot with no search, excludes only metadata, validates replay',async()=>{
 const d=route(question,{previous:parent});
 assert.equal(d.scope,'fixed-web-snapshot');assert.equal(d.previousJobId,parent.jobId);
 let calls=0;const result=await runResearchReview(web({recordUsage:()=>calls++}));
 assert.equal(calls,1);assert.deepEqual(result.tools,[]);assert.match(result.text,/小型叙述性综述/);
 assert.match(result.text,/〔W3〕.*题录/);assert.match(result.text,/未见显著组间差异。.*〔W2〕/);
 const snapshot={sources:result.sources,runtime:result.runtimeEvidence};
 assert.equal(assertReviewOutput(result.validation,snapshot).narrative.items.length,2);
 const bad=structuredClone(result.validation);bad.review.narrative.items[0].quote='wrong';
 assert.throws(()=>assertReviewOutput(bad,snapshot));
});
test('03.4 web snapshot refuses undersized or oversized batches before attempting a model call',async()=>{
 for(const ctx of [{sources:webSources.slice(0,1)},{tokenBudget:50}]){
  await assert.rejects(runResearchReview(web({...ctx,synthesize:async()=>assert.fail('must not generate')})),/SMART_INPUT_LIMIT|EVIDENCE_INSUFFICIENT|FILTER_EMPTY|RESEARCH_NO_ABSTRACT/);
 }
});

test('03.4 unmeasured syndrome or a mixed syndrome cannot enter the clinical evidence set',async()=>{
 const first={...route('国内外关于肝郁气滞证的客观化研究发展到什么程度了？',{networkIntent:{schema:'hub-network-intent.v1',enabled:true}}),jobId:'syndrome'};
 const d=route(question,{previous:first});
 const sources=[
  {...webSources[0],title:'Objective assessment in liver qi stagnation syndrome',text:'Blood metabolomics was studied in patients with liver qi stagnation syndrome.'},
  {...webSources[1],title:'Other population',text:'We tested diagnostic models in patients with liver qi stagnation and spleen deficiency.'}
 ];
 await assert.rejects(runResearchReview(web({taskPlan:d.taskPlan,sources,synthesize:async()=>assert.fail('must not generate')})),/RESEARCH_NO_ABSTRACT/);
});

test('03.4 fixed batch must not bury contrary results under optimistic wording or claim equivalence',()=>{
 for(const edit of [v=>v.items[0].summary='两种治疗完全等效。',v=>v.items[0].summary='治疗组显著改善。',v=>v.comparison='所有研究一致显示干预显著有效。']){
  const v=proposal();edit(v);assert.throws(()=>accept(v));
 }
});
test('03.4 rechecks original item locations even if someone recalculates the outer hashes',async()=>{
 const result=await runResearchReview(web());
 const v=structuredClone(result.validation);v.review.narrative.items[1].start=300;
 v.reviewHash=routeDigest(v.review);
 assert.throws(()=>assertReviewOutput(v,{sources:result.sources,runtime:{...result.runtimeEvidence,reviewHash:v.reviewHash}}));
});

test('03.4 reopening a frozen synthesis revalidates its parent, with no second model call or cross-account content',async()=>{
 const sign=body=>({...body,hash:routeDigest(body)});
 const owner={tenantId:'tenant',accountId:'owner',studyGroupId:'group',researchProjectId:'project'},session={id:'scope'};
 const old=sign({schema:'hub-web-evidence.v1',policyHash,sources:webSources,runtime:{runtime:'hub-opencode'}});
 const d=route(question,{previous:parent});
 const context=sign({schema:'hub-web-context.v1',policyHash,networkEnabled:false,parentHash:old.hash,parentJobId:parent.jobId,sources:old.sources});
 let calls=0;
 const answer=await runResearchReview(web({recordUsage:()=>calls++}));
 const evidence=sign({schema:'hub-web-evidence.v1',contextHash:context.hash,policyHash,sources:answer.sources,tools:[],runtime:answer.runtimeEvidence});
 const message={id:'message',content:answer.text,meta:{provenance:{webEvidence:evidence,webOutput:answer.validation}}};
 const jobs=[{id:'synthesis',assistantMessageId:message.id,payload:{hubSkillRoute:{decision:d},hubWebContext:context,hubWebEvidence:evidence}},
  {id:parent.jobId,payload:{hubSkillRoute:{decision:parent},hubWebEvidence:old}}]
  .map(job=>({...owner,sessionId:session.id,status:'completed',...job}));
 const tx={knowledgeChatJob:{findFirst:async({where})=>jobs.find(j=>Object.entries(where).every(([k,v])=>j[k]===v))}};
 const service=createSmartSearchSession({tenantId:owner.tenantId,transaction:fn=>fn(tx),routing:{validateInTx:async()=>true}});
 const projection=async(user=owner)=>(await service.project(user,session,[message]))[0];
 assert.equal((await projection()).meta.sourceStatus,'snapshot');
 assert.equal((await projection()).content,answer.text);
 assert.equal((await projection({...owner,accountId:'other'})).meta.sourceStatus,'restricted');
 jobs.pop();
 const denied=await projection();
 assert.equal(denied.meta.sourceStatus,'restricted');assert(!JSON.stringify(denied).includes('NCT01020304'));
 assert.equal(calls,1);
});

test('03.4 an incidental mood scale is retained for inspection but not summarized as a depression trial',async()=>{
 const other={...webSources[2],coverage:'abstract',title:'Acupuncture for chronic insomnia',text:'We measured anxiety and self-rating depression scale scores.'};
 const direct={...webSources[0],title:'Trial of acupuncture',text:webSources[0].text+' We enrolled adults with moderate depressive disorder.'};
 const input=web({sources:[direct,webSources[1],other]});
 const synthesize=input.synthesize;
 const x=await runResearchReview({...input,synthesize:async args=>{
  assert.deepEqual(JSON.parse(args.text).sources.map(s=>s.id),['W1','W2']);
  return synthesize(args);
 }});
 assert.match(x.text,/〔W3〕未核实抑郁症为研究人群/);
 assert.equal(assertReviewOutput(x.validation,{sources:x.sources,runtime:x.runtimeEvidence}).narrative.items.length,2);
});

test('03.4 isolates a numeric retelling only when the original choice and two other summaries are independently valid',async()=>{
 const sources=[...webSources.slice(0,2),{...webSources[0],id:'W3',title:'Another trial'}];
 const proposed=proposal();
 proposed.items.push({id:'P3',key:'P3.2',summary:'差值达到了未报告的 55 分。'});
 const request=()=>web({sources,synthesize:async()=>({text:JSON.stringify(proposed).replaceAll('P','W'),runtimeEvidence:{runtime:'hub-opencode'}})});
 const x=await runResearchReview(request());
 assert.equal(x.validation.status,'partial');assert.doesNotMatch(x.text,/55/);
 assert.match(x.text,/仅保留原句/);
 const checked=assertReviewOutput(x.validation,{sources:x.sources,runtime:x.runtimeEvidence});
 assert.equal(checked.narrative.items[2].withheld,true);assert.match(checked.narrative.items[2].quote,/group improved/);
 proposed.items[2].key='P1.1';await assert.rejects(runResearchReview(request()),/SMART_OUTPUT_INVALID/);
 proposed.items[2].key='P3.2';proposed.items[1].summary='观察值为 80 分。';
 await assert.rejects(runResearchReview(request()),/SMART_OUTPUT_INVALID/);
});

test('03.4 preserves other null findings with source location and rejects a mood covariate in a title',async()=>{
 const sources=[{...webSources[0],text:webSources[0].text+' No significant metabolic changes were detected.'},
  webSources[1],{...webSources[2],coverage:'abstract',title:'Post-dialysis fatigue independent of depression symptoms',text:'Adjusted for depression symptoms, sleep quality improved.'}];
 const x=await runResearchReview(web({sources}));
 assert.match(x.text,/〔W3〕未核实抑郁症为研究人群/);assert.match(x.text,/No significant metabolic changes/);
 const checked=assertReviewOutput(x.validation,{sources:x.sources,runtime:x.runtimeEvidence});
 const [c]=checked.narrative.cautions;assert.equal(c.id,'W1');assert.equal(sources[0].text.slice(c.start),c.quote);
});

test('03.4 limits the qualitative group reference to source-backed baseline changes and rechecks all other quantities',async()=>{
 const sources=[...webSources.slice(0,2),{...webSources[0],id:'W3',title:'Another trial',text:'Both groups improved compared to baseline.'}];
 const proposed=proposal(),item={id:'P3',key:'P3.1',summary:'两组评分均较基线下降。'};
 proposed.items.push(item);
 const request=()=>runResearchReview(web({sources,synthesize:async()=>({text:JSON.stringify(proposed).replaceAll('P','W'),runtimeEvidence:{runtime:'hub-opencode'}})}));
 const x=await request();assert.match(x.text,/原文所述各组评分均较基线下降/);
 assertReviewOutput(x.validation,{sources:x.sources,runtime:x.runtimeEvidence});
 for(const bad of ['两组评分均较基线下降 33 分。','两组间差异优于对照组。']){
  item.summary=bad;assert.equal((await request()).validation.review.narrative.items[2].withheld,true);
 }
 item.summary='两组评分均较基线下降。';sources[2].text='Patients improved compared to baseline.';
 assert.equal((await request()).validation.review.narrative.items[2].withheld,true);
});

test('03.4 a translated pattern name and an incidental scale are not a psychiatric cohort',async()=>{
 const other={...webSources[2],coverage:'abstract',title:'Acupuncture for diminished ovarian reserve of liver depression',text:'Patients with ovarian reserve loss of liver depression completed a depression scale.'};
 const x=await runResearchReview(web({sources:[...webSources.slice(0,2),other]}));
 assert.deepEqual(x.validation.review.narrative.items.map(i=>i.id),['W1','W2']);
 assert.match(x.text,/〔W3〕未核实抑郁症为研究人群/);
});

test('03.4 an explicit negative between-group observation can be expressed without a group count, never a positive effect',async()=>{
 const sources=[...webSources.slice(0,2),{...webSources[0],id:'W3',title:'Comparison',text:'The analysis found no significant difference in sleep quality between groups.'}];
 const proposed=proposal(),item={id:'P3',key:'P3.1',summary:'两组间睡眠质量差异无统计学意义。'};
 proposed.items.push(item);
 const request=()=>runResearchReview(web({sources,synthesize:async()=>({text:JSON.stringify(proposed).replaceAll('P','W'),runtimeEvidence:{runtime:'hub-opencode'}})}));
 const x=await request();assert.equal(x.validation.review.narrative.items.at(-1).summary,'组间睡眠质量差异无统计学意义。');
 assertReviewOutput(x.validation,{sources:x.sources,runtime:x.runtimeEvidence});
 item.summary='两组间差异无统计学意义，平均值为 88 分。';
 assert.equal((await request()).validation.review.narrative.items.at(-1).withheld,true);
 item.summary='两组间有显著差异。';await assert.rejects(request(),/SMART_OUTPUT_INVALID/);
});

test('03.4 binds a negative comparison to its analysis population and keeps an opposite secondary analysis visible',async()=>{
 const primary='The intention-to-treat analysis found no statistically significant difference in sleep quality between groups.';
 const secondary='In the per-protocol analysis sleep quality improved significantly.';
 const input=[{...webSources[0],text:primary+' '+secondary},webSources[1]];
 const proposed=proposal(),item=proposed.items[1];item.key='P1.1';item.summary='意向性分析未检出睡眠质量的组间显著差异。';
 const run=()=>runResearchReview(web({sources:input,synthesize:async()=>({text:JSON.stringify(proposed).replaceAll('P','W'),runtimeEvidence:{runtime:'hub-opencode'}})}));
 const x=await run(),data=assertReviewOutput(x.validation,{sources:x.sources,runtime:x.runtimeEvidence});
 assert.equal(data.narrative.items[0].quote,primary);
 assert.match(x.text,/per-protocol analysis sleep quality/);
 for(const unsafe of ['符合方案分析未发现组间显著差异。','未发现局限，组间疗效相当。','意向性分析中治疗组表现更佳。']){
  item.summary=unsafe;await assert.rejects(run(),/SMART_OUTPUT_INVALID/);
 }
 item.key='P1.2';item.summary='治疗组睡眠质量显著改善。';
 await assert.rejects(run(),/SMART_OUTPUT_INVALID/);
});

test('03.4 preserves mixed outcomes and their opposite clause instead of selecting a convenient positive sentence',async()=>{
 const positive='Intention-to-treat analysis revealed higher symptom scores in the treatment group.';
 const contrast='The study reported improved energy, but did not show effects on depressive symptoms.';
 const input=[{...webSources[0],title:'Trial in major depressive disorder',text:positive+' '+contrast},webSources[1]];
 const proposed=proposal(),item=proposed.items[1];item.summary='精力有所改善，但未观察到对抑郁症状的影响。';
 const run=()=>runResearchReview(web({sources:input,synthesize:async({text})=>{
  assert.deepEqual(JSON.parse(text).sources[0].mustUse,['W1.2']);
  return {text:JSON.stringify(proposed).replaceAll('P','W'),runtimeEvidence:{runtime:'hub-opencode'}};
 }}));
 const x=await run(),data=assertReviewOutput(x.validation,{sources:x.sources,runtime:x.runtimeEvidence});
 assert.equal(data.narrative.items[0].quote,contrast);
 assert.deepEqual(data.narrative.cautions.map(q=>q.quote),[positive]);
 item.summary='精力和抑郁症状均明显改善。';await assert.rejects(run(),/SMART_OUTPUT_INVALID/);
 item.key='P1.1';item.summary='意向性分析显示干预组症状评分较高。';await assert.rejects(run(),/SMART_OUTPUT_INVALID/);
});

test('03.4 the subject outcome survives compaction and cross-paper comparisons must cite distinct included sources',async()=>{
 const primary='HAMD scores decreased significantly compared with the control group.';
 const other='Anxiety scores were significantly lower compared with baseline.';
 const input=[{...webSources[0],title:'Depression trial',text:primary+' '+(other+' ').repeat(22)},webSources[1],
  {...webSources[0],id:'W3'}, {...webSources[0],id:'W4'}];
 const proposed=proposal();proposed.items[1].key='P1.1';
 for(const id of ['P3','P4'])proposed.items.push({id,key:id+'.2',summary:'研究组较对照组改善更多。'});
 const run=()=>runResearchReview(web({sources:input,previous:{selectedIds:input.map(s=>s.id)},tokenBudget:5450,synthesize:async({text})=>{
  const [{choices}]=JSON.parse(text).sources;
  assert(choices.length<23);assert(choices.some(c=>c.text===primary));
  return {text:JSON.stringify(proposed).replaceAll('P','W'),runtimeEvidence:{runtime:'hub-opencode'}};
 }}));
 const contrast={ids:['P1','P2'],text:'前者报告评分下降，后者未检出显著差异。'};
 proposed.contrasts=[contrast];
 const x=await run();assert.match(x.text,/后者未检出显著差异。 〔W1、W2〕/);
 assert.equal(assertReviewOutput(x.validation,{sources:x.sources,runtime:x.runtimeEvidence}).narrative.contrasts.length,1);
 for(const ids of [['P1','P1'],['P2'],['P1','P5']]){
  proposed.contrasts=[{...contrast,ids}];await assert.rejects(run(),/SMART_OUTPUT_INVALID/);
 }
 for(const text of ['两项研究得出确切结论。','个别次要结局未达标。','研究均证实有效。']){
  proposed.contrasts=[{...contrast,text}];await assert.rejects(run(),/SMART_OUTPUT_INVALID/);
 }
});

test('a group that did not reach significance must not be reported as unchanged',async()=>{
 const text='Scores were significantly reduced in the intervention group but not in the control group.';
 const input=[{...webSources[0],text},webSources[1]];
 const value=proposal(),item=value.items[1];item.key='P1.1';
 const run=()=>runResearchReview(web({sources:input,synthesize:async()=>({text:JSON.stringify(value).replaceAll('P','W'),runtimeEvidence:{runtime:'hub-opencode'}})}));
 item.summary='干预组显著降低，对照组未下降。';await assert.rejects(run(),/SMART_OUTPUT_INVALID/);
 item.summary='干预组下降达显著，对照组未达显著。';await run();
});

test('03.4 includes JSON escapes in the gateway reservation bound before starting a provider',async()=>{
 const {modelTokenBound}=await import('./smart-search-runtime.mjs');
 const sources=webSources.map(s=>({...s,text:s.text+' Methods: '+' "quoted"'.repeat(55)+'.'}));
 const full=web({sources});let bound,estimate;
 await runResearchReview({...full,synthesize:async args=>{
  const {instruction,text}=args;
  bound=modelTokenBound([{role:'system',content:instruction},{role:'user',content:text}],[]);
  estimate=Buffer.byteLength(instruction)+Buffer.byteLength(text)+2300;
  return full.synthesize(args);
 }});
 assert(bound>estimate);
 await runResearchReview({...full,tokenBudget:estimate,synthesize:async args=>{
  const {instruction,text}=args;
  assert(modelTokenBound([{role:'system',content:instruction},{role:'user',content:text}],[])<=estimate);
  assert.equal(JSON.parse(text).sources.length,2);
  return full.synthesize(args);
 }});
});

test('03.4 retains the comparison after vs. and checks opposite observations in the same outcome domain',async()=>{
 const sources=[
  {...webSources[0],title:'Depression trial in older adults',text:'Patients improved, but did not show effects on depressive symptoms.'},
  {...webSources[1],title:'Depression trial',text:'The arm had a greater reduction in HAMD score than the comparator (A vs. B).'},
  {...webSources[0],id:'W3',title:'Depression trial'}
 ];
 const proposed={comparison:'研究人群和干预不同，需核对可比性。',items:[
  {id:'W1',key:'W1.1',summary:'病情好转，但未见抑郁症状改善。'},
  {id:'W2',key:'W2.1',summary:'治疗组抑郁评分降幅更大。'},
  {id:'W3',key:'W3.2',summary:'治疗组改善更多。'}
 ],contrasts:[{ids:['W1','W2'],text:'抑郁症状的观察不同，不能直接合并。'}]};
 const run=()=>runResearchReview(web({sources,taskPlan:{...web({}).taskPlan,topic:'针灸干预抑郁症'},synthesize:async({text})=>{
  assert.deepEqual(JSON.parse(text).compareIds,['W1','W2']);
  return {text:JSON.stringify(proposed),runtimeEvidence:{runtime:'hub-opencode'}};
 }}));
 const result=await run();assert.equal(result.validation.review.narrative.items[1].quote,sources[1].text);
 proposed.contrasts[0].ids=['W1','W3'];await assert.rejects(run(),/SMART_OUTPUT_INVALID/);
 proposed.contrasts=[{ids:['W1','W2'],text:'老年人群的结果存在分歧。'}];await assert.rejects(run(),/SMART_OUTPUT_INVALID/);
});

test('03.4 separates attainment from general improvement and replays the actual sham arm definition',async()=>{
 const groups='Participants were divided into an active group and a sham group.';
 const quote='Intention-to-treat analysis found no statistically significant difference in achieving remission between groups.';
 const sources=[{...webSources[0],text:groups+' '+quote},webSources[1]];
 const data=proposal(),item=data.items[1];
 const run=()=>runResearchReview(web({sources,synthesize:async({text})=>{
  const [first,second]=JSON.parse(text).sources;
  assert.equal(first.groups,groups);assert.equal(second.groups,undefined);
  assert.match(first.focus,/达标比例/);
  return {text:JSON.stringify(data).replaceAll('P','W'),runtimeEvidence:{runtime:'hub-opencode'}};
 }}));
 item.summary='意向性分析未发现症状改善有显著差异。';
 await assert.rejects(run(),/SMART_OUTPUT_INVALID/);
 item.summary='意向性分析未检出缓解比例的显著差异。';
 const r=await run();
 assert.match(r.text,/分组与对照原句/);
 const result=assertReviewOutput(r.validation,{sources:r.sources,runtime:r.runtimeEvidence});
 assert.deepEqual(result.narrative.groups,[{id:'W1',key:'W1.1',start:0,quote:groups}]);
});
