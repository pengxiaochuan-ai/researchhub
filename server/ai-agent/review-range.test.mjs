import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewRoute,reviewOffers} from './research-review-route.mjs';
import {createAgentOrigin} from '../research-studies/agent-origin.mjs';
import {reviewRange} from './review-range.mjs';
import {createSmartSearchSession} from './smart-search-session.mjs';
import {routeDigest,routeSkillTask} from './skill-routing.mjs';

const q='只查 PubMed 中近一年针灸治疗抑郁症的5篇随机对照试验';
const origin='2026-12-21',today='2026-12-24';
const route=(text,previous,asOf=today,enabled=true)=>reviewRoute({text,previous,asOf,networkIntent:{schema:'hub-network-intent.v1',enabled},skillKey:'search'});
const parent={...route(q,null,origin),jobId:'source'},initial=parent.taskPlan.plan;
const follow='请将检索范围从近一年扩大到三年，其他条件不变。';

test('02.4 verified source period is checked at its own date, the requested period at the new date',()=>{
 for(const text of [follow,'把近一年扩大到近三年','近一年扩大到三年','把上次近一年的检索范围扩大到近三年','范围扩展至3年，其他条件保持不变','沿用原检索条件，扩大至3年','扩大至近三年针灸治疗抑郁症的研究','将近1年扩展至最近3年','把时间放宽到三年','扩大至近三年','把范围扩大到近三年','沿用原条件，将时间范围扩大到过去三年','将近１２个月扩大至３年']){
  const actual=route(text,parent);
  assert.equal(actual?.scope,'public-web',text);
  assert.equal(actual.previousJobId,'source');
  assert.equal(actual.taskPlan.expand,true);
  assert.deepEqual(actual.taskPlan.plan,{...initial,date:{start:'2023-12-24',end:today},asOf:today});
  assert.notEqual(route(text,parent,today,false)?.scope,'public-web');
 }
 assert.deepEqual(parent.taskPlan.plan.date,{start:'2025-12-21',end:origin});
});

test('02.4 an incorrect or ambiguous source period, unhandled filters and missing history never widen the query',()=>{
 const intent={schema:'hub-network-intent.v1',enabled:true};
 for(const text of ['把近两年扩大到三年','从近一年扩大到近2024年','近一年扩大到六个月','将近一年扩大到近三年或四年','将近一年扩大至三年，另查18岁以下儿童','扩大到三年，排除研究数据','不要扩大至三年','把近一年扩大到三年，改看其他病种','从近1年扩大到近3年，再查成人','请检索近一年和近三年针灸治疗抑郁症的文献','继续检索，把近一年扩大到三年，不包含电针']){
  const actual=routeSkillTask({text,previous:parent,asOf:today,context:{kind:'hub'},networkIntent:intent,smartSearchEnabled:true,researchReviewEnabled:true});
  assert.notEqual(actual.scope,'public-web',text);
 }
 assert.equal(route(follow,null).status,'clarify');
 assert.equal(route(follow,{...parent,jobId:undefined}).status,'clarify');
});

test('02.4 prompt to authorize the next search retains verified conditions and disappears on new invocation',()=>{
 const pending={id:'pending',role:'user',content:follow};
 const jobs=[{userMessageId:'pending',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}];
 const messages=[{id:'0',role:'user',content:q},{role:'assistant',meta:{sourceStatus:'snapshot',provenance:{webOutput:{review:{topic:initial.topic,date:initial.date}}}}},pending];
 const offer=reviewOffers(messages,jobs).get(pending.id);
 assert.deepEqual(offer.indexes,initial.indexes);
 assert.deepEqual(offer.designs,initial.designs);
 assert.equal(offer.limit,initial.limit);
 assert.equal(offer.expanded,follow);
 assert.equal(reviewOffers([...messages,{...pending,id:'again',meta:{hubCommand:{networkIntent:{enabled:true}}}}],jobs).size,0);
 assert.equal(reviewOffers([{role:'assistant',meta:{sourceStatus:'restricted'}},pending],jobs).size,0);
});


test('02.4 count identifiers across both indexes and withhold inconsistent matches',()=>{
 const current=route(follow,parent).taskPlan.plan;
 const source=(id,pmid,doi)=>({id,url:'https://example.org/'+id,title:'Identical title',pmid,doi});
 const previous={plan:initial,sources:[source('a','1','https://doi.org/10.1000/abc'),source('b','2',''),source('c','3','10.1000/c')]};
 const sources=[source('W1','','10.1000/ABC'),source('W2','2',''),source('W3','3','10.1000/d'),source('W4','4',''),source('W5','2','10.1000/c')];
 const view=reviewRange({plan:current,sources},previous);
 assert.deepEqual(view.added,['W4']);
 assert.deepEqual(view.repeated,['W1','W2']);
 assert.deepEqual(view.conflicting,['W3','W5']);
 assert(!JSON.stringify(view).includes('https://'));
 assert.equal(reviewRange({plan:{...current,topic:'失眠'},sources},previous).unavailable,true);
});

async function batches({defer=false}={}){
 const owner={tenantId:'t',accountId:'a',studyGroupId:'g',researchProjectId:'p'},session={id:'s'};
 const jobs=[],messages=[],calls=[];
 const match=(row,where)=>Object.entries(where).every(([k,v])=>k==='payload'?routeDigest(row.payload)===routeDigest(v.equals):row[k]===v);
 const matchesSession=where=>match({...owner,...session,status:'active',deletedAt:null},where);
 const tx={
  $executeRaw:async()=>1,
  session:{findFirst:async({where})=>matchesSession(where)?{...session,contextKey:'hub:lingshu-xinyu'}:null},
  researchProject:{findFirst:async()=>({id:'p'})},
  researchProjectMembership:{findFirst:async()=>({id:'member'})},
  studyGroupMembership:{findFirst:async()=>({role:{menuPermissions:['workbench','knowledge'],buttonPermissions:['chat.use']}})},
  knowledgeChatJob:{
   findFirst:async({where})=>jobs.find(row=>match(row,where)),
   updateMany:async({where,data})=>{
    const row=jobs.find(row=>match(row,where));if(!row)return{count:0};
    Object.assign(row,data);return{count:1};
   },
  },
  message:{findFirst:async({where})=>messages.find(row=>match(row,where))},
  auditLog:{create:async()=>{}}
 };
 const service=createSmartSearchSession({tenantId:owner.tenantId,transaction:cb=>cb(tx),routing:{
  validateInTx:async(tx,u,s,id,route)=>assert.equal(routeDigest(route.decision),route.snapshotHash),
  assertNetwork:async()=>true,
 }});
 const quote='Participants were assigned to acupuncture or usual care.';
 const source=id=>({id,pmid:id,url:'https://example.org/'+id,text:quote,title:'Acupuncture for depression: randomized controlled trial',
  date:id==='1'?'2026-01-01':'2024-01-01',coverage:'abstract',index:'pubmed'});
 const run=async(id,query,decision,sources,synthesize)=>{
  const skillRoute={snapshotHash:routeDigest(decision),decision};
  const job={...owner,id,sessionId:session.id,status:'processing',payload:{hubSkillRoute:skillRoute}};
  jobs.push(job);
  const turn={user:owner,sessionId:session.id,jobId:id,skillRoute,query};
  turn.web=await service.prepare(turn);
  const result=await service.execute(turn,{
   search:async(plan,{authorize})=>{
    assert(await authorize());calls.push({type:'read',plan});
    return {sources,receipts:[{source:'pubmed',index:'pubmed',returned:sources.length,total:sources.length,status:'complete'}]};
   },
   synthesize:synthesize??(async()=>{
    calls.push({type:'synthesize'});
    return {text:JSON.stringify({items:[{id:'W1',summary:'比较针刺与常规照护。',quote}],hypothesis:{ids:['W1'],text:id==='source'?'针刺与常规照护相比效果如何？':'针刺与常规照护的效果能否持续？'}}),runtimeEvidence:{runtime:'hub-opencode',providerCalls:1}};
   }),tokenBudget:24576,recordUsage:()=>{},filterText:t=>t,
  });
  const message={id:'msg-'+id,role:'assistant',tenantId:owner.tenantId,sessionId:'s',content:result.text,meta:{provenance:service.provenance(turn,result.text)}};
  messages.push(message);job.assistantMessageId=message.id;job.status='completed';
 };
 await run(parent.jobId,q,route(q,null,origin),[source('1')]);
 const expand=()=>run('expanded',follow,route(follow,parent),[source('1'),source('2')]);
 if(!defer)await expand();
 return {jobs,messages,calls,owner,service,tx,expand,run,read:(messages,user=owner)=>service.project(user,session,messages)};
}

test('02.4 and 04.4 reopening a derived batch is read-only, including across message pages',async()=>{
 const {jobs,messages,calls,read}=await batches();
 const saved=structuredClone({jobs,messages});
 const [old,next]=await read(messages);
 assert.deepEqual(old.meta.reviewRange.current.date,initial.date);
 assert.equal(old.meta.reviewRange.previous,undefined);
 const range=next.meta.reviewRange;
 assert.deepEqual(range.previous,old.meta.reviewRange.current);
 assert.equal(range.candidates.before.question,'针刺与常规照护相比效果如何？');
 assert.equal(range.candidates.after.question,'针刺与常规照护的效果能否持续？');
 assert.deepEqual(range.candidates.before.links.map(r=>r.url),['https://example.org/1']);
 assert(!JSON.stringify(range).includes('Participants were assigned'));
 assert.deepEqual(range.current.date,{start:'2023-12-24',end:today});
 assert.deepEqual(range.added,['W2']);assert.deepEqual(range.repeated,['W1']);
 assert.deepEqual(await read([messages[1]]),[next]);
 assert.deepEqual(await read([messages[0]]),[old]);
 assert.deepEqual({jobs,messages},saved);
 assert.deepEqual(calls.map(c=>c.type),['read','synthesize','read','synthesize']);
 const pending={id:'retry',role:'user',content:follow};
 const offer=reviewOffers([old,pending],[{userMessageId:pending.id,status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}]).get(pending.id);
 assert.deepEqual(offer.indexes,initial.indexes);
 assert.deepEqual(offer.designs,initial.designs);
 assert.equal(offer.limit,initial.limit);
});

test('02.4 no historical details on another account or altered prior message',async()=>{
 const {jobs,messages,read}=await batches();
 assert((await read(messages,{accountId:'different'})).every(m=>m.meta.sourceStatus==='restricted'&&!m.meta.reviewRange));
 messages[0].content+='changed';
 const [old,next]=await read(messages);
 assert.equal(old.meta.sourceStatus,'restricted');
 assert.equal(next.meta.sourceStatus,'snapshot');assert(next.meta.reviewRange.unavailable);
 assert(!next.meta.reviewRange.previous);
 jobs[0].accountId='other';
 assert((await read([messages[1]]))[0].meta.reviewRange.unavailable);
});

test('02.4 a failed expansion can be offered again only while the original verified scope is current',async()=>{
 const {messages,read,calls}=await batches();
 const [old,next]=await read(messages);
 const failed={id:'retry',role:'user',content:follow,meta:{hubCommand:{networkIntent:{enabled:true}}}};
 const jobs=[{userMessageId:failed.id,status:'failed',errorMessage:'RESEARCH_INDEX_UNAVAILABLE'}];
 const offer=reviewOffers([old,failed],jobs).get(failed.id);
 assert.equal(offer.retry,true);assert.equal(offer.expanded,follow);
 assert.deepEqual(offer.indexes,['pubmed']);assert.deepEqual(offer.designs,['rct']);
 assert.equal(offer.limit,5);
 assert.equal(reviewOffers([old,failed,next],jobs).size,0);
 assert.equal(reviewOffers([old,failed,{...failed,id:'again'}],jobs).size,0);
 assert.equal(reviewOffers([failed],jobs).size,0);
 const legacy=structuredClone(old);delete legacy.meta.reviewRange;
 assert.equal(reviewOffers([legacy,failed],jobs).size,0);
 assert.equal(calls.length,4);
});

test('04.4 saved project origin remains bound to the first answer after another batch and a cold read',async()=>{
 const {messages,calls,owner,service,tx,expand}=await batches({defer:true});
 const user={...owner,authVersion:1};
 const origin=()=>createAgentOrigin({secret:'synthetic-unit-test-only',readResult:(u,ref)=>service.readReview(tx,u,ref)});
 const save=async message=>{
  const api=origin();
  const ref={purpose:'project',studyGroupId:'g',researchProjectId:'p',sessionId:'s',messageId:message.id,version:message.meta.provenance.webEvidence.hash};
  const {token}=await api.issue(tx,user,ref);
  const {values,sourceAgentResult:proof,locator}=await api.project(tx,user,token,{save:true});
  return {values,proof,locator};
 };
 const prior=await save(messages[0]);
 assert.match(prior.values.question,/相比效果如何/);
 const first=await origin().savedProject(tx,user,prior);
 await expand();
 const current=await save(messages[1]);
 assert.match(current.values.question,/效果能否持续/);
 assert.notEqual(prior.proof.version,current.proof.version);
 assert.deepEqual(await origin().savedProject(tx,user,prior),first);
 const wrong=await origin().savedProject(tx,user,{...prior,locator:current.locator});
 assert(wrong.unavailable);assert(!wrong.titles);
 assert.equal(calls.length,4);
});

for(const shared of [false,true])test('syndrome methods require the exact independently reviewable passage, shared sentence='+shared,async()=>{
 const {messages,owner,service,tx,run,read}=await batches({defer:true});
 const user={...owner,authVersion:1};
 const api=createAgentOrigin({secret:'synthetic-unit-test-only',readResult:(u,ref)=>service.readReview(tx,u,ref)});
 const query='在PubMed检索近三年抑郁症肝郁气滞证客观化研究的5篇论文';
 const group='Patients with depression were classified into liver qi stagnation or heart and spleen deficiency subtypes according to TCM diagnosis.';
 const method='EEG was recorded during rest.';
 const passage=shared?'Patients with depression were classified into liver qi stagnation syndrome and other subtypes and underwent EEG recording.':group+' '+method;
 const row=(id,title)=>({title,id,pmid:id,url:'https://pubmed.ncbi.nlm.nih.gov/'+id+'/',index:'pubmed',types:[],date:'2025-11-02',coverage:'abstract',text:passage+' No differences were found.'});
 const sources=[row('12345678','Major depressive disorder and clinical subtypes'),row('23456789','Case report of major depressive disorder'),
  row('2','Clinical classification of depressive disorders'),{...row('34567890','EEG classification study'),text:group+' '+('Other details were described. '.repeat(21))+method}];
 await run('methods',query,route(query),sources,async({text})=>({
  text:JSON.stringify({items:JSON.parse(text).sources.map(s=>({id:s.id,key:s.choices[0].key}))}),runtimeEvidence:{runtime:'hub-opencode',providerCalls:1}
 }));
 const m=messages.at(-1);
 // Before this change old stored messages had no capability or derived IDs.
 assert(!m.meta.reviewPlanBasisIds);
 const [view]=await read([m]);
 assert.deepEqual(view.meta.reviewPlanBasisIds,['W1']);
 const ref={purpose:'plan',studyGroupId:'g',researchProjectId:'p',sessionId:'s',messageId:m.id,version:m.meta.provenance.webEvidence.hash};
 const {token}=await api.issue(tx,user,ref),plan=await api.plan(tx,user,token);
 assert.equal(plan.sources.length,1);
 assert.equal(plan.sources[0].quote,passage);
 assert.equal(m.meta.provenance.webOutput.review.groupBindingVersion,2);
 assert.equal(plan.sources[0].requireExactExcerpt,true);
 assert(!plan.sources[0].text&&!plan.sources[0].summary);
 const denied=e=>e.code==='RESEARCH_AGENT_ORIGIN_CHANGED';
 await assert.rejects(api.issue(tx,user,{...ref,purpose:'project'}),denied);
 await assert.rejects(api.project(tx,user,token),denied);
 await assert.rejects(api.plan(tx,{...user,accountId:'other'},token),denied);
 m.meta.provenance.webOutput.review.rows[0].quote='A revised sentence.';
 assert.equal((await read([m]))[0].meta.sourceStatus,'restricted');
 await assert.rejects(api.plan(tx,user,token),denied);
});
