import test from 'node:test';
import assert from 'node:assert/strict';
import {runResearchReview,assertReviewOutput,selectPapers,filterPapers,evidenceRow} from './research-review.mjs';
import {routeSkillTask} from './skill-routing.mjs';
const question='最新的针灸 领域 关于治疗抑郁症有那些方案';
const route=(text,on=true,previous)=>routeSkillTask({text,context:{kind:'hub'},researchReviewEnabled:true,smartSearchEnabled:true,researchDesignEnabled:true,networkIntent:{schema:'hub-network-intent.v1',enabled:on},previous,asOf:'2026-12-21'});
const selected=route(question),parent={...selected,jobId:'parent'};
const sources=[
 {id:'a',title:'Electroacupuncture for depression: randomized controlled trial',text:'Participants were assigned to electroacupuncture or sham acupuncture. In the control group, visits lasted 2 weeks. Electroacupuncture was delivered at 5 Hz twice weekly.',doi:'10.1000/test',pmid:'1'},
 {id:'b',title:'Acupuncture for depression',text:'We compared manual acupuncture and routine care. Acupoints included GV20.',doi:'10.1000/demo',pmid:'2'},
 {id:'t',title:'Acupuncture in depression',text:'A registry title only',coverage:'registry',index:'trials'}
].map((r,i)=>({index:'europepmc',url:'https://example.org/'+i,date:'2026-12-01',coverage:'abstract',types:[],...r}));
const proposal={items:[{id:'W1',summary:'比较电针与假针对照。',quote:'Participants were assigned to electroacupuncture or sham acupuncture.'},{id:'W2',summary:'比较手针与常规照护。',quote:'We compared manual acupuncture and routine care.'}],hypothesis:{text:'可进一步比较不同对照方式。',ids:['W1','W2']}};
const receipt={source:'europepmc',index:'europepmc',status:'complete',returned:3,total:3};
function settings(extra={}){
 return {taskPlan:selected.taskPlan,query:question,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,filterText:t=>t,tokenBudget:24576,
  search:async()=>({sources,receipts:[receipt]}),synthesize:async()=>({text:JSON.stringify(proposal),runtimeEvidence:{runtime:'hub-opencode',providerCalls:1}}),recordUsage:()=>{},...extra};
}
test('original question, spelling and restrictive conditions',()=>{
 for(const q of [question,'最新的针灸领域关于治疗抑郁症有哪些方案','近两年针灸治疗抑郁症有哪些方案']){
  assert.deepEqual(route(q).taskPlan.plan.date,{start:'2024-12-21',end:'2026-12-21'});
  assert.equal(route(q).taskPlan.plan.topic,'针灸干预抑郁症');
  assert.equal(route(q,false).status,'clarify');
 }
 assert.ok(route('请检索PubMed中针灸治疗抑郁症的论文').requiredTools.includes('pubmed_search_articles'));
 assert.deepEqual(route('检索最新的针灸治疗抑郁症的论文和临床试验注册记录').taskPlan.plan.indexes,['europepmc','trials']);
 for(const q of ['仅限本领域，'+question,'上传的病历，'+question,'只纳入成人，'+question])assert.notEqual(route(q).scope,'public-web');
});
test('follow-ups only reference fixed parent even with network enabled',()=>{
 for(const q of ['其中哪些已经开展了随机对照研究？','只看电针，跟普通针刺比较','把相关研究的穴位和疗程整理成表格','结合我们现有的脑电设备能做什么研究？']){
  for(const enabled of [false,true]){
   const d=route(q,enabled,parent);
   assert.equal(d.scope,'fixed-web-snapshot',q);
   assert.deepEqual(d.requiredTools,['hub_web_snapshot']);
  }
 }
 const more=route('最近三年还有哪些值得研究的方向？',true,parent);
 assert.equal(more.taskPlan.plan.date.start,'2023-12-21');
 assert.equal(more.scope,'public-web');
});
test('deduplicate by strong ids, never use a registry as intervention evidence',async()=>{
 const {sources:rows,omitted}=selectPapers([...sources,{...sources[0],id:'dup'},{...sources[0],id:'another',pmid:'222'},{...sources[1],pmid:null,doi:null,url:'https://example.org/x',date:'2020-01-01'}],selected.taskPlan.plan);
 assert.equal(rows.length,3);assert.equal(omitted.length,3);
 assert.deepEqual(filterPapers(rows,'其中哪些为随机对照？').map(s=>s.id),['W1']);
 const row=evidenceRow(rows[0]);assert(row.fields.some(f=>f.quote.endsWith('5 Hz twice weekly.')));
 assert(row.fields.every(f=>rows[0].text.slice(f.offset,f.offset+f.quote.length)===f.quote));
 const executed=await runResearchReview(settings({search:async()=>({sources:sources.slice(0,2),receipts:[receipt]})}));
 const view=assertReviewOutput(executed.validation,{sources:executed.sources,runtime:executed.runtimeEvidence});
 assert.equal(view.rows.length,2);assert.equal(view.rows[1].summary,'比较手针与常规照护。');
 assert.throws(()=>assertReviewOutput({...executed.validation,review:{...view,rows:[]}},{sources:executed.sources,runtime:executed.runtimeEvidence}));
 const frozen=await runResearchReview(settings({taskPlan:route('只看电针',false,parent).taskPlan,networkEnabled:false,
   query:'只看电针',sources:executed.sources,previous:executed.runtimeEvidence,search:()=>assert.fail(),authorizeNetwork:()=>assert.fail()}));
 assert.equal(frozen.validation.review.rows.length,1);assert.deepEqual(frozen.tools,[]);
});
test('unsupported numbers and misattributed quotes are withheld, no blind retries',async()=>{
 const executed=await runResearchReview(settings({synthesize:async()=>({text:JSON.stringify({items:[{...proposal.items[0],summary:'治疗100次'},{...proposal.items[1],quote:proposal.items[0].quote}]}),runtimeEvidence:{}})}));
 assert(!executed.text.includes('100'));assert.equal(executed.validation.status,'candidate-only');
 for(const status of ['failed','complete']){
  await assert.rejects(runResearchReview(settings({search:async()=>({receipts:[{status}],sources:[]}),synthesize:()=>assert.fail()})),status==='failed'?/RESEARCH_INDEX_UNAVAILABLE/:/SMART_NO_RECORD/);
 }
 await assert.rejects(runResearchReview(settings({authorizeNetwork:async()=>false,search:()=>assert.fail()})),/HUB_NETWORK_DISABLED/);
});


import {reviewOffers} from './research-review-route.mjs';
test('one-shot actions require verified parent, retain topic and suppress duplicates on reload',()=>{
 const first={id:'m',role:'user',content:question};
 const jobs=[{userMessageId:'m',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}];
 assert.equal(reviewOffers([first],jobs).get('m').command,question);
 assert.equal(reviewOffers([first,{...first,id:'new',meta:{hubCommand:{networkIntent:{enabled:true}}}}],jobs).size,0);
 const expand={...first,content:'最近三年还有哪些值得研究的方向？'};
 const answer={role:'assistant',meta:{sourceStatus:'snapshot',provenance:{webOutput:{review:{topic:selected.taskPlan.plan.topic}}}}};
 assert.equal(reviewOffers([expand],jobs).size,0);
 assert.equal(reviewOffers([answer,expand],jobs).get('m').topic,selected.taskPlan.plan.topic);
 for(const content of ['只看本领域，'+question,'查看我的病历，'+question,'内部研究编号123，'+expand.content]){
  assert.equal(reviewOffers([answer,{...first,content}],jobs).size,0);
 }
});
test('separate symptom, comorbidity, animal and trial protocol candidates; rank clinical abstracts first',async()=>{
 const others=['Electroacupuncture for depressive symptoms','Hearing loss with anxiety or depression: a randomized controlled trial','Acupuncture for depression in mice','Study protocol for a randomized trial'].map((title,i)=>({...sources[1],id:'ex-'+i,title,pmid:'',doi:'',url:'https://example.org/other'+i}));
 let stage;
 const out=await runResearchReview(settings({search:async()=>({receipts:[receipt],sources:[...others,...sources.slice(0,2)]}),recordStage:async s=>{stage=s;},
 synthesize:async({text})=>{const papers=JSON.parse(text).sources;assert.deepEqual(papers.map(r=>r.id),['W1','W2']);return{text:JSON.stringify(proposal),runtimeEvidence:{}};}}));
 assert.equal(stage.records,6);assert.equal(stage.abstracts,2);
 assert.equal(out.validation.review.rows.filter(row=>row.summary).length,2);
 assert.match(out.text,/未覆盖/);
});
test('index stage survives a provider failure and receipts contain no question or abstracts',async()=>{
 const stages=[];
 await assert.rejects(runResearchReview(settings({recordStage:async s=>stages.push(s),synthesize:async()=>{throw Error('interrupted');}})),/interrupted/);
 assert.deepEqual(stages,[{schema:'hub-review-stage.v1',records:3,abstracts:2,status:'complete'}]);
 await assert.rejects(runResearchReview(settings({search:async()=>({receipts:[{status:'failed'}],sources:[]}),recordStage:async s=>stages.push(s)})),/RESEARCH_INDEX_UNAVAILABLE/);
 assert.equal(stages[1].status,'failed');
});
test('preserve units and group mentions in separate source sentences, including compact Hz',()=>{
 const s={...sources[0],text:'Manual acupuncture used ST36 twice weekly. Electroacupuncture used 5Hz. The control group received 2 Hz.'};
 const f=evidenceRow(s).fields.filter(v=>v.field==='刺激频率');
 assert.deepEqual(f.map(v=>v.mentions),[['电针'],['对照组']]);
 assert.equal(f[0].quote,'Electroacupuncture used 5Hz.');assert.equal(f[1].quote,'The control group received 2 Hz.');
});
