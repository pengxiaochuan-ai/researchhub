import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewRoute,reviewOffers} from './research-review-route.mjs';
import {assertReviewOutput,runResearchReview,selectPapers} from './research-review.mjs';
import {candidateBasis,proximityLevel,nearestPlan} from './syndrome-evidence.mjs';
import {createSmartSearchSession} from './smart-search-session.mjs';
import {SMART_POLICY_HASH} from './smart-search-contract.mjs';
import {routeDigest} from './skill-routing.mjs';
import {comparableIndexQuery} from './research-index.mjs';

const first='在PubMed检索近三年抑郁症肝郁气滞证客观化研究的5篇论文';
const compare='请比较这批论文的研究对象、证型依据、测量方法、对照和结局';
const nearest='请查找这个方向最相似的研究，判断需要调整哪些创新点';
const asOf='2026-12-23';
const route=(text,enabled=true,previous)=>reviewRoute({text,networkIntent:{schema:'hub-network-intent.v1',enabled},skillKey:'search',previous,asOf});
const parent={...route(first),jobId:'original'};
const cohort='Patients with depression were classified into liver qi stagnation or heart and spleen deficiency subtypes according to TCM diagnosis.';
const method='EEG was recorded during rest.';
const result='There were no differences observed between the groups.';
const make=(id,text)=>({id:'a-'+id,title:'Liver qi stagnation in a cohort with major depressive disorder',index:'pubmed',coverage:'abstract',types:[],text,pmid:String(id),url:'https://pubmed.ncbi.nlm.nih.gov/'+id+'/',date:'2025-11-02'});
const original=make(1,[cohort,method,result].join(' '));
const related=make(2,[cohort,method,'The model was externally validated on a separate cohort.'].join(' '));
const resultFor=(items=[original])=>({sources:items,receipts:[{index:'pubmed',status:'complete',total:items.length,returned:items.length}]});
async function review(extra={}){
 const r=await runResearchReview({taskPlan:parent.taskPlan,query:first,networkEnabled:true,
  authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:24576,
  recordUsage:()=>{},search:async()=>resultFor(),synthesize:async({text})=>{
   const {sources}=JSON.parse(text);
   return {text:JSON.stringify({items:sources.map(s=>({id:s.id,key:s.choices[0].key})),question:{focus:'external',ids:sources.map(s=>s.id)}}),runtimeEvidence:{runtime:'hub-opencode'}};
  },...extra});
 assertReviewOutput(r.validation,{runtime:r.runtimeEvidence,sources:r.sources});
 return r;
}
test('P0 compare cohort, clinical criteria, measurement and negative finding with separate exact offsets',async()=>{
 const prior=await review();
 const matrix=route(compare,false,parent);
 assert.equal(matrix.scope,'fixed-web-snapshot');
 const output=await review({taskPlan:matrix.taskPlan,query:compare,sources:prior.sources,networkEnabled:false,previous:prior.runtimeEvidence,authorizeNetwork:()=>assert.fail(),search:()=>assert.fail()});
 assert.deepEqual(output.tools,[]);
 assert.match(output.text,/逐篇证据核对/);
 assert.match(output.text,/有结果原句/);
 const fields=output.validation.review.rows[0].fields;
 for(const [field,expected] of [['研究人群',cohort],['证型依据线索',cohort],['比较条件',cohort],['结果线索',result]]){
  const item=fields.find(f=>f.field===field);
  assert.equal(item.quote,expected);
  assert.equal(original.text.slice(item.offset,item.offset+item.quote.length),expected);
 }
 fields.at(-1).quote='altered';
 output.runtimeEvidence.reviewHash=output.validation.reviewHash=routeDigest(output.validation.review);
 assert.throws(()=>assertReviewOutput(output.validation,{runtime:output.runtimeEvidence,sources:output.sources}));
});
test('no actual method or outcome is inferred from goals, previous work or citations',async()=>{
 const goal=make(9,'Patients with depression and liver qi stagnation syndrome were recruited. We aimed to identify biomarkers.');
 await assert.rejects(review({search:async()=>resultFor([goal]),synthesize:()=>assert.fail()}),/RESEARCH_NO_ABSTRACT/);
 const r=await review({search:async()=>resultFor([make(3,cohort+' '+method+' Previous studies showed a difference.')]),query:compare});
 assert.match(r.text,/结局未核实/);
});
test('P0 nearby work requires a verified parent, a bounded request and separate permission',()=>{
 for(const text of [nearest,'有没有人做过类似的工作？','请检索方向相似的论文并说明有何创新','查找当前方向的近似工作']){
  const command=route(text,true,parent);
  assert.equal(command.taskPlan.nearest,true,text);
  assert.equal(command.scope,'public-web');
  assert.equal(command.previousJobId,'original');
  assert.equal(route(text,false,parent)?.status,'clarify');
  assert(!route(text)?.taskPlan?.nearest);
 }
 for(const prefix of ['课题编号x','仅使用内部资料','病历号','请改为儿童病例','不要联网','仅近一年','改成哮喘']){
  assert(!route(prefix+nearest,true,parent)?.taskPlan?.nearest,prefix);
 }
});
test('nearby work has independent terms and overlap labels, close evidence suspends the claim',async()=>{
 const prior=await review();
 const basis=candidateBasis(prior.validation.review);
 const plan=nearestPlan(parent.taskPlan.plan,basis);
 assert.deepEqual(plan.date,parent.taskPlan.plan.date);
 assert.deepEqual(plan.indexes,['pubmed']);
 assert.equal(plan.limit,5);
 assert.deepEqual(plan.terms[2],parent.taskPlan.plan.terms[2]);
 assert.match(comparableIndexQuery({...plan,index:'pubmed'}),/external validation/);
 assert.notDeepEqual(plan.terms,parent.taskPlan.plan.terms);
 const settings={taskPlan:route(nearest,true,parent).taskPlan,query:nearest,sources:prior.sources,previous:{...prior.runtimeEvidence,basis}};
 const r=await review({...settings,search:async args=>{
  assert.deepEqual(args,plan);
  return resultFor([original,related]);
 }});
 assert.match(r.text,/上轮已有题录/);
 assert.match(r.text,/暂缓原创新主张/);
 assert.equal(proximityLevel(r.validation.review.similar),'close');
 const same=await review({...settings,search:async()=>resultFor([original])});
 assert.equal(proximityLevel(same.validation.review.similar),'none');
 assert.match(same.text,/暂不能确认新颖性/);
 const planned=make(11,cohort+' '+method+' The model will be externally validated on another population.');
 const other=await review({...settings,search:async()=>resultFor([planned])});
 assert.equal(proximityLevel(other.validation.review.similar),'near');
 assert.match(other.text,/建议收窄方向/);
 await assert.rejects(review({...settings,previous:null,search:assert.fail}),/HUB_WEB_CONTEXT_CHANGED/);
 await assert.rejects(review({...settings,authorizeNetwork:async()=>false,search:assert.fail}),/HUB_NETWORK_DISABLED/);
});
test('registration and papers both remain in a small combined selection',()=>{
 const study={...make(3,'NCT12340000 summary'),index:'trials',coverage:'registry'};
 const papers=[original,{...related,index:'europepmc'},study];
 const chosen=selectPapers(papers,{limit:2,indexes:['pubmed','europepmc','trials']});
 assert.equal(chosen.sources.length,2);
 assert(chosen.sources.some(s=>s.coverage==='registry'));
 assert(chosen.sources.some(s=>s.coverage==='abstract'));
});
test('a natural follow-up binds only the previous verified message for this actor and project',async()=>{
 const r=await review();
 const user={tenantId:'t',accountId:'a',studyGroupId:'g',researchProjectId:'p'};
 const signed=body=>({...body,hash:routeDigest(body)});
 const evidence=signed({schema:'hub-web-evidence.v1',policyHash:SMART_POLICY_HASH,sources:r.sources,runtime:r.runtimeEvidence});
 const message={id:'m',content:r.text,meta:{provenance:{webEvidence:evidence,webOutput:r.validation}}};
 const old={assistantMessageId:'m',payload:{hubWebEvidence:evidence}};
 const job={payload:{}},turn={user,query:nearest,sessionId:'s',jobId:'q',skillRoute:{snapshotHash:'hash',decision:route(nearest,true,parent)}};
 const tx={knowledgeChatJob:{findFirst:async({where})=>{
  assert.equal(where.accountId,user.accountId);assert.equal(where.researchProjectId,user.researchProjectId);
  return where.id==='q'?job:old;
 },updateMany:async({data})=>{Object.assign(job,data);return{count:1};}},message:{findFirst:async()=>message}};
 const service=createSmartSearchSession({tenantId:'t',transaction:f=>f(tx),routing:{validateInTx:async()=>{}}});
 turn.web=await service.prepare(turn);
 assert.equal(turn.web.networkEnabled,true);
 assert.equal(turn.web.previous.basis.focus,'external');
 assert.deepEqual(turn.web.previous.basis.ids,['W1']);
 await service.validate(turn);
 delete job.payload.hubWebContext;
 message.content='tampered';
 await assert.rejects(service.prepare(turn),/HUB_WEB_CONTEXT_CHANGED/);
});
test('crosswalk is bound to the trial ID, rechecked from source and explicit when the reference is missing',async()=>{
 const query='同时查询针灸治疗抑郁症的论文与临床试验';
 const plan={...parent.taskPlan.plan,topic:'针灸干预抑郁症',indexes:['pubmed','trials']};
 delete plan.evidenceFocus;
 const registration={...make(4,'NCT01234567 summary'),id:'NCT01234567',url:'https://clinicaltrials.gov/study/NCT01234567',index:'trials',coverage:'registry'};
 const paper={...make(3,'Participants were assigned to acupuncture or sham acupuncture. Trial: NCT01234567.'),title:'Acupuncture for depression'};
 const request=sources=>review({query,taskPlan:{...parent.taskPlan,plan},search:async()=>resultFor(sources),synthesize:async()=>({text:'{"items":[]}',runtimeEvidence:{}})});
 const out=await request([paper,registration]);
 assert.match(out.text,/论文与试验登记核对/);
 assert.match(out.text,/NCT01234567/);
 assert.match(out.text,/摘要提及/);
 const data=out.validation.review;
 data.crosswalk.groups[0].nct='NCT00000000';
 out.validation.reviewHash=out.runtimeEvidence.reviewHash=routeDigest(data);
 assert.throws(()=>assertReviewOutput(out.validation,{runtime:out.runtimeEvidence,sources:out.sources}));
 const missing=await request([{...paper,text:'Participants were assigned to acupuncture or sham acupuncture.'}]);
 assert.match(missing.text,/未核实相同登记号/);
});
test('only the failed local proximity request offers the exact new public terms',async()=>{
 const prior=await review();
 const messages=[
  {id:'i',role:'user',content:first},
  {role:'assistant',meta:{sourceStatus:'snapshot',provenance:{webOutput:prior.validation}}},
  {id:'q',role:'user',content:nearest}
 ];
 const jobs=[{userMessageId:'q',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}];
 const offer=reviewOffers(messages,jobs).get('q');
 assert.deepEqual(offer.indexes,['pubmed']);
 assert.deepEqual(offer.terms,nearestPlan(parent.taskPlan.plan,candidateBasis(prior.validation.review)).terms);
 assert.equal(reviewOffers([...messages,{role:'user',id:'again',content:nearest,meta:{hubCommand:{networkIntent:{enabled:true}}}}],jobs).size,0);
 messages[2].content='禁止联网，'+nearest;
 assert(!reviewOffers(messages,jobs).has('q'));
});
test('pre-matrix linked answer still verifies with its original source fields and policy',async()=>{
 const {linkedInstruction,linkedFields,renderMeasurements}=await import('./syndrome-measures.mjs');
 const {evidenceRow}=await import('./research-review.mjs');
 const r=await review();
 const v=r.validation;
 for(const row of v.review.rows){
  const source=r.sources.find(s=>s.id===row.id);
  row.fields=evidenceRow(source).fields.concat(linkedFields(source,row));
 }
 delete r.runtimeEvidence.measureDirection;
 v.policy=routeDigest(linkedInstruction);
 v.reviewHash=r.runtimeEvidence.reviewHash=routeDigest(v.review);
 v.textHash=routeDigest(renderMeasurements(v.review));
 assertReviewOutput(v,{runtime:r.runtimeEvidence,sources:r.sources});
 assert(!v.review.rows[0].fields.some(f=>f.field==='结果线索'));
});
test('old and new similarity signals both flag unsupported novelty, never count an overlap as new',()=>{
 assert.equal(proximityLevel({papers:[{shared:true,method:['EEG'],design:true,samePopulation:true}]}),'close');
 assert.equal(proximityLevel({papers:[{shared:true,method:['EEG'],design:false,samePopulation:true}]}),'none');
});

test('a subtype validation proposal does not cite a second disease or a treatment-only cohort',()=>{
 const row=(id,population,method,subtypes)=>({id,methods:[method],fields:[{field:'研究人群',mentions:[population]},...subtypes?[{field:'证候分组'}]:[]]});
 const rows=[row('A','甲病','代谢组学',false),row('B','乙病','近红外脑成像',false),row('C','乙病','脑电',true),row('D','丙病','代谢组学',true)];
 assert.deepEqual(candidateBasis({rows,direction:{focus:'external',ids:['A','B','C','D']}}),{focus:'external',ids:['C'],methods:['脑电'],populations:['乙病']});
});

test('nearest search retains the chosen population without replacing an explicit restriction',()=>{
 const seed={focus:'external',methods:['脑电'],populations:['抑郁相关人群']};
 const terms=[['pattern'],['measure']];
 assert.deepEqual(nearestPlan({terms},seed).terms[2],['depression','depressive disorder','MDD']);
 assert.deepEqual(nearestPlan({terms:[...terms,['depression']]},seed).terms[2],['depression']);
 assert.equal(nearestPlan({terms},{...seed,populations:['unapproved']}).terms.length,2);
 assert.equal(terms.length,2);
});

test('each approved focus compiles to a bounded Europe PMC and PubMed query',()=>{
 const initial=route('国内外关于肝郁气滞证的客观化研究发展到什么程度了？').taskPlan.plan;
 for(const focus of ['change','external','incremental','repeat']){
  const plan=nearestPlan(initial,{focus,methods:['脑电','代谢组学'],populations:['抑郁相关人群']});
  for(const index of ['europepmc','pubmed']){
   const q=comparableIndexQuery({...plan,index});
   assert.match(q,/depressive disorder/);
   assert.match(q,/liver qi stagnation/);
   if(focus==='change')assert.match(q,/longitudinal/);
  }
 }
});

test('a fixed comparison cannot replace the original cohort with an earlier paper using the same method',async()=>{
 const seed='国内外关于肝郁气滞证的客观化研究发展到什么程度了？';
 const initial={...route(seed),jobId:'seed'};
 const otherDisease={...make(7,cohort.replace('depression','gallstones')+' '+method),title:'Liver qi stagnation in gallstones'};
 const prior=await review({taskPlan:initial.taskPlan,query:seed,search:async()=>resultFor([otherDisease,original]),
  synthesize:async()=>({text:JSON.stringify({items:['W1','W2'].map(id=>({id,key:'S1'})),question:{focus:'external',ids:['W2']}}),runtimeEvidence:{runtime:'hub-opencode'}})});
 const basis=candidateBasis(prior.validation.review);
 assert.deepEqual(basis.populations,['抑郁相关人群']);
 const matrix={...route(compare,false,initial),jobId:'matrix'};
 const settings={taskPlan:matrix.taskPlan,query:compare,networkEnabled:false,sources:prior.sources,previous:{...prior.runtimeEvidence,basis},
  search:async()=>assert.fail(),authorizeNetwork:async()=>assert.fail()};
 const comparison=await review(settings);
 assert.equal(comparison.validation.review.rows.length,2);
 assert.deepEqual(comparison.validation.review.direction,prior.validation.review.direction);
 const retained=candidateBasis(comparison.validation.review);
 assert.deepEqual(retained,basis);
 const tampered=structuredClone(comparison.runtimeEvidence);
 tampered.fixedBasis.ids=['W1'];
 assert.throws(()=>assertReviewOutput(comparison.validation,{runtime:tampered,sources:comparison.sources}),/HUB_WEB_CONTEXT_CHANGED/);
 const follow=await review({taskPlan:route(nearest,true,matrix).taskPlan,query:nearest,sources:comparison.sources,
  previous:{...comparison.runtimeEvidence,basis:retained},search:async plan=>{
   assert.deepEqual(plan.terms[2],['depression','depressive disorder','MDD']);
   return resultFor([related]);
  }});
 // This is a new batch, so W1 may now be a different article.
 assert.deepEqual(follow.validation.review.direction,{focus:'external',ids:['W1']});
 const lost=await review({...settings,synthesize:async()=>({text:JSON.stringify({items:[{id:'W1',key:'S1'}],question:{focus:'external',ids:['W1']}}),runtimeEvidence:{runtime:'hub-opencode'}})});
 assert.match(lost.text,/逐篇证据核对/);
 assert.equal(candidateBasis(lost.validation.review),null);
});


test('an earlier matrix and proximity snapshot still verify without the new continuation fields',async()=>{
 const {linkedInstruction}=await import('./syndrome-measures.mjs');
 const root=await review();
 const previous={...root.runtimeEvidence,basis:candidateBasis(root.validation.review)};
 for(const query of [compare,nearest]){
  const frozen=query===compare;
  const taskPlan=route(query,!frozen,parent).taskPlan;
  const {validation,runtimeEvidence,sources}=await review({query,taskPlan,previous,networkEnabled:!frozen,sources:root.sources});
  validation.policy=routeDigest({instruction:linkedInstruction,comparison:'source-sentences.v1'});
  if(frozen)delete runtimeEvidence.fixedBasis;
  else delete runtimeEvidence.proximity.basis.ids;
  assertReviewOutput(validation,{runtime:runtimeEvidence,sources});
 }
});

test('separate method comparison requires explicit scope and preserves the syndrome anchor, offsets and seen records',async()=>{
 const query='请查找相近研究，方法查重不限证候，判断创新点如何调整。';
 const taskPlan=route(query,true,parent).taskPlan;
 assert.equal(taskPlan.methodSearch,true);
 assert.equal(route(query,false,parent).status,'clarify');
 for(const q of [nearest,'不要'+query,'仅内部资料'+query,query+'限定儿童'])assert(!route(q,true,parent)?.taskPlan?.methodSearch);
 const prior=await review();
 const basis=candidateBasis(prior.validation.review);
 const external={...make(3,['The study included patients with major depressive disorder and patients with other psychiatric disorders.',method,
  'We developed a classifier at the first site, which was validated using data from the remaining sites.',
  'Cortical responses distinguished between the primary diagnosis and other disorders.'].join(' ')),title:'Independent validation'};
 const previous={...prior.runtimeEvidence,basis};
 const calls=[];
 const search=async plan=>{
  calls.push(plan);
  return calls.length%2?resultFor():resultFor([external,external,make(4,'A study will be performed.')]);
 };
 const r=await review({taskPlan,query,search,sources:prior.sources,previous});
 assert.equal(calls.length,2);
 assert.deepEqual(calls[0],nearestPlan(parent.taskPlan.plan,basis));
 assert.deepEqual(calls[1].indexes,calls[0].indexes);
 assert.deepEqual(calls[1].date,calls[0].date);
 assert.deepEqual(calls[1].terms[0],calls[0].terms[2]);
 assert.doesNotMatch(JSON.stringify(calls[1].terms),/liver qi/i);
 const view=r.validation.review;
 assert.equal(view.rows.length,2);
 assert.equal(view.similar.papers.length,1);
 assert.equal(view.rows[1].methodComparison.shared,false);
 assert.equal(view.rows[1].methods,undefined);
 assert.equal(view.rows[1].fields.length,4);
 for(const f of view.rows[1].fields)assert.equal(external.text.slice(f.offset,f.offset+f.quote.length),f.quote);
 assert.match(r.text,/建议收窄创新点/);
 const again=await review({taskPlan,query,search,sources:r.sources,previous:{...previous,seen:r.runtimeEvidence.proximity.identifiers}});
 assert.equal(again.validation.review.rows[1].methodComparison.shared,true);
 assert.match(again.text,/已读，未计新增/);
 assert.match(again.text,/建议收窄创新点/);
 await assert.rejects(review({taskPlan,query:nearest,search:assert.fail,sources:r.sources,previous}),/HUB_WEB_CONTEXT_CHANGED/);
 const changed=structuredClone(r.validation);
 changed.review.rows[1].fields[0].offset++;
 const reviewHash=changed.reviewHash=routeDigest(changed.review);
 assert.throws(()=>assertReviewOutput(changed,{runtime:{...r.runtimeEvidence,reviewHash},sources:r.sources}),/HUB_WEB_CONTEXT_CHANGED/);
});
