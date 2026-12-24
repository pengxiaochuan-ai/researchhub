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
