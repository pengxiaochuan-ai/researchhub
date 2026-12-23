import test from 'node:test';
import assert from 'node:assert/strict';
import {supportsLocalMeasurement,measureItem} from './syndrome-measures.mjs';
import {researchQuestion} from './research-question.mjs';
import {compileAgentQuestion} from '../hub-sources/agent-question-plan.mjs';
import dictionary from '../hub-sources/search-dictionary-v1.json' with {type:'json'};
import {reviewOffers,reviewRoute} from './research-review-route.mjs';
import {runResearchReview,assertReviewOutput} from './research-review.mjs';
import {routeDigest} from './skill-routing.mjs';
const q='国内外关于肝郁气滞证的客观化研究发展到什么程度了？';
const route=(text,enabled=true)=>reviewRoute({text,networkIntent:{schema:'hub-network-intent.v1',enabled},skillKey:'search',asOf:'2026-12-23'});
const offer=content=>reviewOffers([{role:'user',id:'user',content}],[{userMessageId:'user',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}]).get('user');
test('natural syndrome question offers a bounded search, never silently authorizes it',()=>{
 assert.equal(route(q,false),null);
 assert.deepEqual(offer(q).indexes,['europepmc','pubmed']);
 const plan=route(q).taskPlan.plan;
 assert.equal(plan.topic,'肝郁气滞证客观化');
 assert.equal(plan.date,null);
 assert(plan.terms[0].includes('liver qi stagnation'));
 assert(plan.terms[1].includes('metabolomics'));
 assert(!JSON.stringify(plan.terms).includes('depression'));
 assert(!JSON.stringify(plan.terms).includes('acupuncture'));
 const local=compileAgentQuestion(q,dictionary);
 assert.equal(local.agentTaskPlan.evidenceFocus,'syndrome-measures');
 assert(local.conceptGroups[0].terms.includes('肝郁气滞证'));
 assert(local.conceptGroups[1].terms.includes('代谢组学'));
 assert.equal(compileAgentQuestion('概述肝郁气滞证客观化的研究进展',dictionary).mode,'mapped');
 for(const t of ['肝郁气滞证的客观化研究有哪些进展？','请梳理肝郁气滞证客观指标的研究现状','肝郁气滞证客观辨识研究进展']){
  assert.equal(researchQuestion(t)?.topic,plan.topic,t);
 }
 for(const text of ['国内外关于肝郁气滞证的客观化研究进展如何？','国内和国外肝郁气滞证的客观化现状','国内与国外肝郁气滞证的客观化研究进行到哪一步了？','国内外肝郁气滞证客观化研究发展得怎么样了？']){
  const other=researchQuestion(text);
  assert.equal(other?.topic,plan.topic,text);
  assert.deepEqual(other.indexes,plan.indexes);
 }
 const limited=route('在PubMed检索近三年抑郁症肝郁气滞证客观化研究的5篇论文').taskPlan.plan;
 assert.deepEqual(limited.indexes,['pubmed']);
 assert.deepEqual(limited.date,{start:'2023-12-23',end:'2026-12-23'});
 assert.equal(limited.limit,5);
 assert(limited.terms[2].includes('depression'));
});
test('an incidental mention outside the measurement sentence is not evidence',()=>{
 assert.equal(supportsLocalMeasurement({title:'慢性腰痛脑成像综述',snippet:'选穴以解肝郁气滞证。另有研究测量脑电。'}),false);
 assert(supportsLocalMeasurement({title:'肝郁气滞证客观化研究'}));
 assert(supportsLocalMeasurement({snippet:'分析肝郁气滞证患者的舌象。'}));
 assert(supportsLocalMeasurement({snippet:'Metabolomics was studied in patients with liver qi stagnation syndrome.'}));
});
test('negation, unsupported constraints or private data never become a broad syndrome query',()=>{
 for(const term of ['仅限本领域','不要联网','上传的附件','病历号ABC','我的研究','仅限成人','不含肝郁脾虚','仅限国内','只看EEG','只看全文','不检索中文','干预后','未公开协议','排除动物研究','仅限中文','研究编号XY','患者张某','只查知网','抑郁症或焦虑症']){
   const query=term+'，'+q;
   assert.equal(offer(query),undefined,term);
   assert.notEqual(route(query)?.scope,'public-web',term);
 }
 assert.equal(offer('肝郁脾虚证的客观化研究发展到什么程度了？'),undefined);
});

const title='Objective assessment in liver qi stagnation syndrome';
const quote='Blood metabolomics was studied in patients with liver qi stagnation syndrome.';
const other='We tested diagnostic models in patients with liver qi stagnation and spleen deficiency.';
const make=(text,id)=>({id:'MED-'+id,index:'europepmc',title,text,coverage:'abstract',date:'2025-08-19',pmid:String(id),url:'https://europepmc.org/article/MED/'+id});
const sources=[make(quote,15),make(other,16),{...make(quote,17),title:'Mouse model',text:quote+' Mice were studied.'}];
async function simulate(input={},items=[{id:'W1',quote,summary:'已在国外独立验证，有效率100%'},{id:'W2',quote:other}]){
 const query=q,receipt={index:'europepmc',status:'complete',returned:3,total:3};
 return runResearchReview({query,taskPlan:route(q).taskPlan,networkEnabled:true,authorize:async()=>true,
  authorizeNetwork:async()=>true,recordUsage:()=>{},tokenBudget:24576,
  search:async()=>({sources,receipts:[receipt,{index:'pubmed',status:'failed',returned:0}]}),
  synthesize:async({instruction,text})=>{
   assert.match(instruction,/客观测量/);
   assert(!text.includes('Mouse model'));
   assert(!text.includes(q));
   return {text:JSON.stringify({items,hypothesis:{text:'随意结果？',ids:['W1']}}),runtimeEvidence:{runtime:'hub-opencode',providerCalls:1}};
  },...input});
}
test('method sentences remain intact with Chinese punctuation and decimal points',()=>{
 const sentence='测量肝郁气滞证患者的舌象与脑电特征。';
 const abstract=make('目的为探索客观指标。'+sentence+'结论有待重复验证。',21);
 assert.deepEqual(measureItem(abstract,sentence,'肝郁气滞证客观化')?.methods,['脑电','舌象']);
 const line='EEG analysis used a 0.5 Hz filter in patients with liver qi stagnation syndrome.';
 assert.deepEqual(measureItem(make(line,22),line,'肝郁气滞证客观化')?.methods,['脑电']);
 assert.equal(measureItem(make(line,22),line.split('.')[1]+'.','肝郁气滞证客观化'),null);
});
test('an abstract with no verified measurement never starts a billed model call',async()=>{
 let calls=0;
 await assert.rejects(simulate({search:async()=>({sources:[make(other,16),make('Liver qi stagnation syndrome was discussed.',18)],receipts:[{status:'complete'}]}),synthesize:async()=>{calls++}}),/RESEARCH_NO_ABSTRACT/);
 assert.equal(calls,0);
});
test('syndrome progress works for observational methods; no invented statistics, comparisons or countries',async()=>{
 const r=await simulate();
 assert.equal(r.validation.status,'partial');
 assert.match(r.text,/代谢组学.*W1/);
 assert.match(r.text,/未覆盖中文专库/);
 assert.doesNotMatch(r.text,/比较干预|针灸|100%|随意结果|已在国外|PubMed/);
 const evidence={runtime:r.runtimeEvidence,sources:r.sources};
 const view=assertReviewOutput(r.validation,evidence);
 assert.equal(view.rows.filter(x=>x.summary).length,1);
 const row=view.rows.find(r=>r.summary);
 assert.equal(row.quote,quote);
 row.summary='错误结论';
 r.validation.reviewHash=evidence.runtime.reviewHash=routeDigest(view);
 assert.throws(()=>assertReviewOutput(r.validation,evidence),/HUB_WEB_CONTEXT_CHANGED/);
});
test('partial or invented quotes and mixed syndromes never support a research conclusion',async()=>{
 for(const item of [{id:'W1',quote:quote.slice(0,-1)},{id:'W1',quote:'Invented EEG findings with liver qi stagnation.'},{id:'W2',quote:other}]){
  const out=await simulate({},[item]);
  assert.equal(out.validation.status,'candidate-only');
  assert.match(out.text,/未核实/);
 }
 await assert.rejects(simulate({authorizeNetwork:async()=>false}),/HUB_NETWORK_DISABLED/);
 await assert.rejects(simulate({search:async()=>({sources:[],receipts:[{status:'failed'}]})}),/RESEARCH_INDEX_UNAVAILABLE/);
});
test('index unavailability offers an explicit retry only for the original public terms',()=>{
 const m={role:'user',id:'web',content:q,meta:{hubCommand:{networkIntent:{enabled:true}}}};
 const job={userMessageId:'web',status:'failed',errorMessage:'RESEARCH_INDEX_UNAVAILABLE'};
 assert.equal(reviewOffers([m],[job]).get('web').retry,true);
 // Failed searches have no snapshot. Session reads can omit hubCommand entirely.
 const local={role:'user',id:'local',content:q};
 const raw=reviewOffers([local,{...m,meta:{}}],[{userMessageId:'local',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'},job]);
 assert.deepEqual([...raw.keys()],['web']);
 assert.equal(raw.get('web').retry,true);
 assert.equal(reviewOffers([m,{...m,id:'next'}],[job]).size,0);
 assert.equal(reviewOffers([{...m,content:'只查本领域，'+q}],[job]).size,0);
 assert.equal(reviewOffers([m],[{...job,errorMessage:'SMART_OUTPUT_INVALID'}]).size,0);
});
test('old failed longitudinal question may be explicitly reissued once as methods only',()=>{
 const content='结合肝郁气滞证辨证结果、舌象、语音及 EEG 特征，探索针灸干预前后的多模态变化？';
 const m={role:'user',id:'user',content},failure={userMessageId:'user',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'};
 assert.deepEqual(offer(content),{design:true,command:content});
 assert.equal(reviewOffers([m,{...m,id:'next'}],[failure]).size,0);
 assert.equal(reviewOffers([m],[{...failure,status:'completed'}]).size,0);
});
