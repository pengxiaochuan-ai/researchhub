import {test} from 'node:test';
import assert from 'node:assert/strict';
import {researchQuestion} from './research-question.mjs';
import {monitorCycle,monitorPreview} from './research-monitor.mjs';

function review(){
 const plan=researchQuestion('最新的针灸 领域 关于治疗抑郁症有那些方案',{asOf:'2026-12-22'});
 return {plan,review:{topic:plan.topic,frozen:false},version:'b'.repeat(64),sources:[
  {id:'W1',pmid:'123',text:'private notes'},
  {id:'W2',doi:'https://doi.org/10.1234/Original'},
  {id:'W3',url:'https://europepmc.org/article/PPR/P3'},
 ]};
}
const allow=async()=>true;
const paper=(id,other={})=>({id:String(id),source:'MED',title:'Synthetic paper '+id,firstPublicationDate:'2026-09-15',
 abstractText:'Do not persist this abstract.',...other});
const preprint=(id,doi)=>paper(id,{source:'PPR',doi});
function indexes({rows=[],hits=rows.length,ids=[],calls=[],cursor='A+B/==',change}={}){
 return async url=>{
  calls.push(url);
  const q=new URL(url).searchParams;
  const substitute=change?.(q);
  if(substitute)return substitute;
  if(q.has('query')){
   const start=q.get('cursorMark')===cursor?5:0;
   return Response.json({hitCount:hits,resultList:{result:rows.slice(start,start+Number(q.get('pageSize')))},nextCursorMark:cursor});
  }
  if(q.has('term')){
   const start=Number(q.get('retstart'));
   return ids===null?new Response('service detail',{status:503}):
    Response.json({esearchresult:{idlist:ids.slice(start,start+Number(q.get('retmax'))),count:String(ids.length),retstart:String(start)}});
  }
  const records=q.get('id').split(',').map(id=>'<PubmedArticle><MedlineCitation><PMID>'+id+'</PMID><Article>'+
   '<ArticleTitle>Peer reviewed '+id+'</ArticleTitle></Article></MedlineCitation></PubmedArticle>').join('');
  return new Response('<PubmedArticleSet>'+records+'</PubmedArticleSet>',{headers:{'content-type':'application/xml'}});
 };
}
const run=(data,previous,options)=>monitorCycle({snapshot:review(),previous,authorize:allow,fetchImpl:indexes(data),...options});

test('preview is catalogued and the only two requests for an empty run use the approved public terms',async()=>{
 const snapshot=review(),preview=monitorPreview(snapshot),calls=[];
 assert.equal(preview.topic,snapshot.plan.topic);
 assert.deepEqual(preview.queries.map(x=>x.index),['europepmc','pubmed']);
 assert.match(preview.queries[0].query,/TITLE_ABS:"acupuncture"/);
 assert.match(preview.queries[1].query,/"acupuncture"\[Title\/Abstract\]/);
 assert.doesNotMatch(JSON.stringify(preview),/FIRST_PDATE|Date - Publication|private|W1/);
 const result=await run({calls});
 assert.equal(result.status,'complete');assert.deepEqual(result.added,[]);
 assert.equal(result.seen.identities.length,3);
 assert.equal(calls.length,2);
 const [first,second]=calls.map(u=>new URL(u).searchParams);
 assert.equal(first.get('query'),preview.queries[0].query);assert.equal(first.get('pageSize'),'5');
 assert.equal(second.get('term'),preview.queries[1].query);assert.equal(second.get('retmax'),'5');
 assert.equal(second.get('sort'),'pub date');
});

test('changed, unsupported, frozen or unrelated sources are refused before dispatch',async()=>{
 const calls=[];
 for(const mutate of [
  s=>s.plan.terms[0].push('unrelated'),s=>s.review.topic='其他',s=>s.review.frozen=true,
  s=>s.sources=[],s=>s.sources=[{id:'W1'}],s=>s.version='changed',
 ]){
  const snapshot=review();mutate(snapshot);
  assert.throws(()=>monitorPreview(snapshot),{code:'REVIEW_DISCOVERY_UNSUPPORTED'});
  await assert.rejects(run({calls},null,{snapshot}),{code:'REVIEW_DISCOVERY_UNSUPPORTED'});
 }
 const {seen}=await run({});
 for(const previous of [{...seen,version:'a'.repeat(64)},{...seen,identities:[]},{}]){
  await assert.rejects(run({calls},previous),{code:'RESEARCH_MONITOR_CHANGED'});
 }
 assert.equal(calls.length,0);
});

test('original identifiers, cross-index matches and later DOI or PMID enrichment never trigger repeat alerts',async()=>{
 const calls=[];
 const rows=[paper(123,{doi:'10.1234/Added'}),preprint('P2','10.1234/ORIGINAL'),preprint('P3'),paper(500),
  ...Array.from({length:6},(_,i)=>paper(i+600))];
 const first=await run({rows,hits:99,ids:['500','700'],calls});
 assert.equal(first.status,'complete');assert.equal(first.receipts[0].matchedButUnread,89);
 assert.equal(first.receipts[1].crossDuplicates,1);
 assert.equal(calls.length,4);assert.equal(first.added.length,8);
 assert.deepEqual(first.added.map(p=>p.pmid),['500','600','601','602','603','604','605','700']);
 assert.ok(first.receipts.every(r=>r.requests.every(t=>t.at&&t.url&&t.status===200&&t.rawHash)));
 assert.doesNotMatch(JSON.stringify([calls,first]),/private|Do not persist|forbidden|W1/);
 const persisted=JSON.parse(JSON.stringify(first.seen));
 const next=await run({rows:[preprint('P4','10.1234/added'),paper(500,{doi:'10.1234/NEW'})],ids:['123','700']},persisted);
 assert.equal(next.status,'complete');assert.deepEqual(next.added,[]);
 assert.deepEqual(persisted,first.seen);
 const later=await run({rows:[preprint('P5','10.1234/new'),preprint('P4'),paper(999)]},next.seen);
 assert.deepEqual(later.added.map(p=>p.pmid),['999']);
});

test('truncated first pages, hidden rows, conflicts and outages preserve prior state and withhold all alerts',async()=>{
 const {seen}=await run({rows:[paper(80,{doi:'10.456/known'})]});
 const copy=structuredClone(seen);
 for(const [data,reason] of [
  [{rows:[paper(81)],hits:90},'RESEARCH_MONITOR_INCOMPLETE'],
  [{rows:[paper(81),paper(82,{title:''})]},'RESEARCH_INDEX_RECORD_OMITTED'],
  [{rows:[paper(81)],ids:null},'RESEARCH_INDEX_HTTP'],
  [{rows:[paper(81),paper(80,{doi:'10.456/Other'})]},'RESEARCH_INDEX_IDENTITY_CONFLICT'],
  [{rows:[paper(81,{doi:'10.456/known'})]},'RESEARCH_INDEX_IDENTITY_CONFLICT'],
  [{rows:[paper(81,{doi:'10.456/X'}),paper(82,{doi:'10.456/x'})]},'RESEARCH_INDEX_IDENTITY_CONFLICT'],
 ]){
  const result=await run(data,seen);
  assert.equal(result.status,'partial');assert.equal(result.reason,reason);
  assert.deepEqual(result.added,[]);assert.deepEqual(result.seen,copy);assert.deepEqual(seen,copy);
 }
 const retry=await run({rows:[paper(81)]},seen);
 assert.deepEqual(retry.added.map(p=>p.pmid),['81']);
 const failed=await run({},null,{fetchImpl:async()=>{throw Error('internal sensitive error');}});
 assert.equal(failed.status,'failed');assert.equal(failed.seen,null);
 assert.doesNotMatch(JSON.stringify(failed),/sensitive/);
});

test('permission loss before PubMed fetch and cancellation both stop delivery',async()=>{
 const calls=[];
 await assert.rejects(run({calls,ids:['300']},null,{authorize:async()=>calls.length<2}),{code:'HUB_NETWORK_DISABLED'});
 assert.equal(calls.length,2);
 const stop=new AbortController();stop.abort();
 await assert.rejects(run({calls},null,{signal:stop.signal}),{name:'AbortError'});
 assert.equal(calls.length,2);
});

test('long titles yield a bounded preview and the full public citation link, never a damaged database string',async()=>{
 const title='𠮷'.repeat(600);
 const {added,receipts}=await run({rows:[paper(700,{title,firstPublicationDate:null,abstractText:null})]});
 assert.equal(added.length,1);
 assert.equal(added[0].url,'https://europepmc.org/article/MED/700');
 assert.equal(added[0].title,'𠮷'.repeat(240)+'…');
 assert.equal(receipts[0].metadataOnly,1);
 assert.equal(receipts[0].undated,1);
 const bad=await run({rows:[paper(701,{title:'broken\u0000title'})]});
 assert.equal(bad.status,'partial');assert.equal(bad.receipts[0].omitted,1);
 assert.deepEqual(bad.added,[]);assert.equal(bad.seen,null);
});

test('identity retention is bounded and never evicts prior records to make room for a new notification',async()=>{
 let seen=null;
 for(let page=0;page<26;page++){
  const rows=Array.from({length:10},(_,i)=>paper(10000+10*page+i));
  const result=await run({rows},seen);
  if(page===25){
   assert.equal(result.status,'limit');assert.equal(result.reason,'RESEARCH_MONITOR_LIMIT');
   assert.deepEqual(result.seen,seen);assert.deepEqual(result.added,[]);
  }else{
   assert.equal(result.status,'complete');seen=result.seen;
   assert.ok(Buffer.byteLength(JSON.stringify(seen))<=65536);
  }
 }
});

const windowData=n=>({
 rows:Array.from({length:n},(_,i)=>paper(800+i)),
 ids:Array.from({length:n},(_,i)=>String(900+i)),
});
test('daily queries use the approved terms, at most two pages per index, and matching PubMed details',async()=>{
 for(const n of [0,1,5,6,9,10,17]){
  const calls=[],v=await run({...windowData(n),calls});
  const expected=Math.min(10,n),pages=n>5?2:1;
  assert.equal(v.status,'complete');
  assert.equal(v.added.length,expected*2);
  const params=calls.map(c=>new URL(c).searchParams);
  const pmc=params.filter(q=>q.has('query')),search=params.filter(q=>q.has('term')),details=params.filter(q=>q.has('id'));
  assert.equal(pmc.length,pages);assert.equal(search.length,pages);assert.equal(details.length,n?pages:0);
  assert.deepEqual(search.map(q=>q.get('retstart')),pages===2?['0','5']:['0']);
  assert.equal(pmc[0].get('cursorMark'),'*');
  if(pages===2)assert.equal(pmc[1].get('cursorMark'),'A+B/==');
  const preview=monitorPreview(review());
  assert.ok(pmc.every(q=>q.get('pageSize')==='5'&&q.get('query')===preview.queries[0].query));
  assert.ok(search.every(q=>q.get('retmax')==='5'&&q.get('term')===preview.queries[1].query));
  assert.deepEqual(details.flatMap(q=>q.get('id').split(',')),windowData(n).ids.slice(0,10));
  for(const r of v.receipts){
   assert.equal(r.pages,pages);
   assert.equal(r.returned,expected);
   assert.equal(r.matchedButUnread,n-expected);
  }
 }
});

test('second page failures, drift and overlapping records never commit either index, then recover once',async()=>{
 const prior=await run({rows:[paper(800)],ids:['900']});
 const before=structuredClone(prior.seen);
 const second=q=>q.get('cursorMark')==='A+B/==';
 const page2=(n=10,start=805,count=5)=>Response.json({hitCount:n,resultList:{result:Array.from({length:count},(_,i)=>paper(start+i))}});
 const pub=(start='5',total='10')=>Response.json({esearchresult:{count:total,retstart:start,idlist:windowData(10).ids.slice(5)}});
 for(const change of [
  q=>second(q)&&new Response('',{status:503}),
  q=>second(q)&&page2(11),
  q=>second(q)&&page2(10,805,4),
  q=>second(q)&&page2(10,804),
  q=>q.get('retstart')==='5'&&pub('0'),
  q=>q.get('retstart')==='5'&&pub('5','11'),
  q=>q.get('retstart')==='5'&&new Response('',{status:503}),
  q=>q.get('id')?.startsWith('905,')&&new Response('',{status:503}),
  q=>q.get('id')?.startsWith('905,')&&indexes()('https://example.org/?id=905'),
 ]){
  const v=await run({...windowData(10),change},prior.seen);
  assert.equal(v.status,'partial');assert.deepEqual(v.added,[]);assert.deepEqual(v.seen,before);
  assert.deepEqual(prior.seen,before);
 }
 for(const cursor of ['','*',null,'x'.repeat(1025)]){
  const calls=[],v=await run({...windowData(11),cursor,calls},prior.seen);
  assert.equal(v.status,'partial');assert.deepEqual(v.seen,before);assert.deepEqual(v.added,[]);
  assert.equal(calls.filter(c=>new URL(c).searchParams.has('query')).length,1);
 }
 const data=windowData(11);
 data.ids[5]='801';
 const retry=await run(data,prior.seen);
 assert.equal(retry.status,'complete');assert.equal(retry.added.length,17);
 assert.equal(retry.receipts[1].crossDuplicates,1);
 const again=await run(data,retry.seen);
 assert.equal(again.status,'complete');assert.deepEqual(again.added,[]);
 assert.deepEqual(again.seen,retry.seen);
});

test('access is checked before each next page, including the second PubMed detail request',async()=>{
 for(const after of [1,2,3,4,5]){
  const calls=[];
  await assert.rejects(run({...windowData(11),calls},null,{authorize:async()=>calls.length<after}),{code:'HUB_NETWORK_DISABLED'});
  assert.equal(calls.length,after);
 }
});
