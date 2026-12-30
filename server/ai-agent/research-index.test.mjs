import {test} from 'node:test';
import assert from 'node:assert/strict';
import {searchResearchIndexes as search} from './research-index.mjs';

const plan = {
  terms: [['acupuncture','electroacupuncture'],['depression','depressive disorder']],
  date: {start:'2023-01-01', end:'2025-12-31'}, designs:[], indexes:['europepmc'], limit:10,
};
const authorize = async () => true;
const json = body => Response.json(body);
const article = id => ({source:'MED',id:String(id),firstPublicationDate:'2024-01-02',title:'Synthetic trial '+id,
  abstractText:'<h4>Methods</h4>Example text.',doi:'10.123/EXAMPLE',pubTypeList:{pubType:['Randomized Controlled Trial']}});
const page = (result, extras={}) => json({resultList:{result},hitCount:result.length,...extras});

test('only emits validated parameters and paginates without sending the original question',async()=>{
  const urls=[];
  const result=await search({...plan,question:'private notes',sessionId:'do-not-emit'},{
    authorize,fetchImpl:async url=>{
      urls.push(url);
      return urls.length===1?page([article(1)],{hitCount:2,nextCursorMark:'A+B=='}):page([article(2)],{hitCount:2});
    }});
  const params=new URL(urls[0]).searchParams;
  assert.equal(params.get('pageSize'),'10');
  assert.match(params.get('query'),/TITLE:"acupuncture" OR TITLE:"electroacupuncture"/);
  assert.match(params.get('query'),/FIRST_PDATE:\[2023-01-01 TO 2025-12-31\]/);
  assert.equal(new URL(urls[1]).searchParams.get('cursorMark'),'A+B==');
  assert.deepEqual(result.sources.map(s=>s.pmid),['1','2']);
  assert.equal(result.sources[0].text,'Methods Example text.');
  assert.equal(result.receipts[0].status,'complete');
  assert.equal(result.receipts[0].pages,2);
  assert.doesNotMatch(JSON.stringify(result),/private notes|do-not-emit/);
});

test('distinct design requests, bounded totals, registrations kept separate from research outcomes',async()=>{
  const {receipts,sources}=await search({...plan,limit:1,indexes:['europepmc','trials'],designs:['rct','systematic-review']},{
    authorize,fetchImpl:async url=>{
      if(url.includes('clinicaltrials.gov'))return json({totalCount:1,studies:[{protocolSection:{
        identificationModule:{nctId:'NCT12345678',briefTitle:'Acupuncture for depression'},
        statusModule:{studyFirstPostDateStruct:{date:'2023-04-09'},overallStatus:'RECRUITING'}
      }}]});
      return page([new URL(url).searchParams.get('query').includes('Systematic Review')?
        {...article(4),pubTypeList:{pubType:['Systematic Review']}}:article(3)]);
    }});
  assert.equal(receipts.length,3);
  assert.match(receipts[0].query,/Randomized Controlled Trial/);
  assert.match(receipts[1].query,/Systematic Review/);
  assert.equal(sources.at(-1).coverage,'registry');
  assert.equal(sources.at(-1).date,'2023-04-09');
  assert.ok(receipts.every(r=>r.status==='complete'));
});

test('candidates with invalid or unverified publication dates stay out of date-bounded results',async()=>{
  const {sources,receipts}=await search({...plan,limit:2},{authorize,fetchImpl:async()=>page([
    article(1),{...article(2),firstPublicationDate:'2025-02-30'},{...article(3),firstPublicationDate:'2026-03-01'},
    {...article(4),abstractText:null},
  ])});
  assert.deepEqual(sources.map(s=>s.coverage),['abstract','metadata']);
  assert.equal(receipts[0].omitted,2);
  assert.equal(receipts[0].status,'partial');
});

test('a timeout or malformed response does not turn into no results, prior pages remain usable',async()=>{
  let i=0;
  const {receipts,sources}=await search({...plan,indexes:['europepmc','trials']},{authorize,fetchImpl:async url=>{
    if(url.includes('clinicaltrials.gov'))return new Response('<html>error</html>',{status:500});
    if(++i===1)return page([article(1)],{hitCount:7,nextCursorMark:'A'});
    if(i===2)throw Error('secret request error');
    return new Response('<html>error</html>',{status:500});
  }});
  assert.equal(sources.length,1);
  assert.deepEqual(receipts.map(r=>r.status),['partial','failed']);
  assert.doesNotMatch(JSON.stringify(receipts),/secret request error/);
});

test('rejects malformed plans, unsafe terms, redirects and withdrawal before any further read',async()=>{
  let calls=0;
  const fetchImpl=async()=>{calls++;return Response.redirect('https://other.example/path');};
  for(const terms of [[['private ID']],[['study-id 4']],[['Acupuncture OR xyz']],[['123456']],[['https://example.org']],[['a@example.org']],[]]){
    await assert.rejects(search({...plan,terms},{authorize,fetchImpl}));
  }
  await assert.rejects(search(plan,{authorize:async()=>false,fetchImpl}));
  await assert.rejects(search(plan,{authorize,fetchImpl,signal:AbortSignal.abort()}));
  assert.equal(calls,0);
  const {receipts}=await search(plan,{authorize,fetchImpl});
  assert.equal(calls,1);assert.equal(receipts[0].status,'failed');
  let revoked=false;
  await assert.rejects(search(plan,{authorize:async()=>{if(revoked)throw Error('revoked');return true;},
    fetchImpl:async()=>{revoked=true;return page([article(1)],{hitCount:2,nextCursorMark:'A'});}}),/revoked/);
});

test('PubMed validates ESearch and EFetch identities, structured abstract, electronic date and publication type',async()=>{
  const urls=[];
  const xml='<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">42</PMID><Article>'+
    '<Journal><JournalIssue><PubDate><Year>2026</Year><Month>Jan</Month><Day>01</Day></PubDate></JournalIssue></Journal>'+
    '<ArticleTitle>Alpha <i>trial</i></ArticleTitle><Abstract><AbstractText Label="RESULTS">Test <i>article</i> result.</AbstractText></Abstract>'+
    '<ArticleDate DateType="Electronic"><Year>2025</Year><Month>11</Month><Day>03</Day></ArticleDate>'+
    '<PublicationTypeList><PublicationType>Randomized Controlled Trial</PublicationType></PublicationTypeList></Article></MedlineCitation>'+
    '<PubmedData><ArticleIdList><ArticleId IdType="doi">10.1234/TEST</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>';
  const res=await search({...plan,indexes:['pubmed'],designs:['rct']},{authorize,fetchImpl:async url=>{
    urls.push(url);
    if(url.includes('esearch.fcgi'))return json({esearchresult:{count:'1',idlist:['42']}});
    return new Response(xml,{headers:{'content-type':'text/xml; charset=UTF-8'}});
  }});
  assert.equal(urls.length,2);assert.ok(urls.every(u=>new URL(u).hostname==='eutils.ncbi.nlm.nih.gov'));
  assert.equal(new URL(urls[1]).searchParams.get('id'),'42');
  const [row]=res.sources;
  assert.equal(row.pmid,'42');assert.equal(row.date,'2025-11-03');
  assert.equal(row.title,'Alpha trial');assert.match(row.text,/Test article result\./);
  assert.deepEqual(row.types,['Randomized Controlled Trial']);
  assert.equal(row.doi,'10.1234/TEST');
  assert.equal(res.receipts[0].status,'complete');
  const mismatch=await search({...plan,indexes:['pubmed']},{authorize,fetchImpl:async url=>
    url.includes('esearch.fcgi')?json({esearchresult:{count:'1',idlist:['91']}}):new Response(xml,{headers:{'content-type':'text/xml'}})});
  assert.equal(mismatch.sources.length,0);
  assert.equal(mismatch.receipts[0].status,'failed');
});

test('topical search uses title first and at most one supplemental abstract query; limits and designs stay fixed',async()=>{
  const urls=[];
  const result=await search({...plan,designs:['rct']},{authorize,fetchImpl:async url=>{
    urls.push(url);return urls.length===1?page([article(5)]):page([article(5),article(6)]);
  }});
  const [a,b]=urls.map(url=>new URL(url).searchParams.get('query'));
  assert.equal(urls.length,2);
  assert.equal(a,'(TITLE:"acupuncture" OR TITLE:"electroacupuncture") AND (TITLE:"depression" OR TITLE:"depressive disorder") AND FIRST_PDATE:[2023-01-01 TO 2025-12-31] AND PUB_TYPE:"Randomized Controlled Trial" sort_date:y');
  assert.equal(b,a.replaceAll('TITLE:', 'TITLE_ABS:'));
  assert.equal(result.receipts[0].scope,'title-then-abstract');
  assert.deepEqual(result.receipts[0].queries,[a,b]);
  assert.deepEqual(result.sources.map(s=>s.pmid),['5','6']);
  assert.equal(result.receipts[0].total,2);
  assert.equal(result.receipts[0].matchedButUnread,0);
});

test('registry fields match the requested topics; second page may omit totalCount',async()=>{
  const ids=[];
  const fixture=(id,title)=>({protocolSection:{identificationModule:{nctId:id,briefTitle:title},
    statusModule:{studyFirstPostDateStruct:{date:'2025-10-12'}}}});
  const res=await search({...plan,indexes:['trials']},{authorize,fetchImpl:async url=>{
    ids.push(url);
    return ids.length===1?json({totalCount:2,studies:[fixture('NCT00000001','Depression and acupuncture')],nextPageToken:'token'}):
      json({studies:[fixture('NCT00000002','Unrelated Acupuncture Study')]});
  }});
  assert.equal(new URL(ids[1]).searchParams.get('pageToken'),'token');
  assert.match(new URL(ids[0]).searchParams.get('query.term'),/AREA\[Condition\]/);
  assert.equal(res.sources[0].id,'NCT00000001');
  assert.equal(res.receipts[0].omitted,1);
  assert.equal(res.receipts[0].pages,2);
  assert.equal(res.receipts[0].total,2);
});

test('quota is shared between all planned subqueries regardless of API-advertised totals',async()=>{
  let n=0;
  const res=await search({...plan,indexes:['europepmc','pubmed','trials'],designs:['rct','systematic-review']},{
    authorize,fetchImpl:async url=>{
      const req=new URL(url);
      n+=Number(req.searchParams.get('pageSize')??req.searchParams.get('retmax'));
      if(req.hostname==='eutils.ncbi.nlm.nih.gov')return json({esearchresult:{count:'0',idlist:[]}});
      if(req.hostname==='clinicaltrials.gov')return json({totalCount:0,studies:[]});
      const result=Array.from({length:Number(req.searchParams.get('pageSize'))},(_,i)=>article(100+i));
      return page(result,{hitCount:123,nextCursorMark:'B'});
    }});
  assert.equal(n,40);
  assert.equal(res.receipts.length,5);
  assert.ok(res.receipts.every(r=>r.pages<=2));
});

test('cancelling in-flight requests prevents later publication or calls',async()=>{
  const ctrl=new AbortController();
  const cause=Error('user cancelled');let n=0;
  await assert.rejects(search({...plan,indexes:['europepmc','pubmed']},{authorize,signal:ctrl.signal,
    fetchImpl:async()=>{n++;ctrl.abort(cause);return page([article(9)]);}}),e=>e===cause);
  assert.equal(n,1);
});

test('XML entity declarations, attribution to references, and forged EFetch PMIDs are rejected',async()=>{
  const {parsePubmedArticles}=await import('./research-index-pubmed.mjs');
  assert.throws(()=>parsePubmedArticles('<!DOCTYPE example [<!ENTITY word "macro">]>',['21']));
  assert.throws(()=>parsePubmedArticles('<PubmedArticleSet><PubmedArticle><Other><PMID>21</PMID></Other></PubmedArticle></PubmedArticleSet>',['21']));
});


test('explicit RCT search keeps verified types only and snapshots inputs before authorization',async()=>{
  const p={...structuredClone(plan),limit:1,designs:['rct']};
  const {sources,receipts}=await search(p,{authorize:async()=>{p.date.end='2024-01-01';return true;},
    fetchImpl:async()=>page([article(5),{...article(6),pubTypeList:{pubType:['Journal Article']}}])});
  assert.equal(sources.length,1);
  assert.equal(receipts[0].omissions.designUnverified,1);
  assert.equal(receipts[0].status,'partial');
});

test('a frozen source window cannot be silently removed when the search returns no hits',async()=>{
  const res=await search({...plan,designs:['systematic-review']},{authorize,fetchImpl:async()=>page([])});
  const receipt=res.receipts[0];
  assert.equal(receipt.status,'complete');
  assert.equal(receipt.pages,2);
  assert.equal(receipt.returned,0);
  assert.ok(receipt.queries.every(q=>q.includes('FIRST_PDATE:[2023-01-01 TO 2025-12-31]')&&q.includes('PUB_TYPE:"Systematic Review"')));
});

test('HTTP responses with untrusted media, payload size, XML, or cursor cannot be rendered as evidence',async()=>{
  for(const fetchImpl of [
    async()=>new Response('content',{headers:{'Content-Type':'text/html'}}),
    async()=>json({payload:'x'.repeat(2097153)}),
    async()=>page([],{hitCount:4,nextCursorMark:'x'.repeat(1200)}),
  ]){
    const result=await search(plan,{authorize,fetchImpl});
    assert.equal(result.receipts[0].status,'failed');
    assert.equal(result.sources.length,0);
  }
});

test('source text keeps comparison operators and ranges between known display tags',async()=>{
  const {sources}=await search({...plan,limit:1},{authorize,fetchImpl:async()=>page([
    {...article(5),abstractText:'<p>Test < 42 and control > 5 units.</p>'}
  ])});
  assert.equal(sources[0].text,'Test < 42 and control > 5 units.');
});

const linkedRecord=(id,pmid,type='RESULT')=>({protocolSection:{
 identificationModule:{nctId:id,briefTitle:'Acupuncture for depression'},
 statusModule:{studyFirstPostDateStruct:{date:'2024-06-05'}},
 referencesModule:{references:[{type,pmid}]}
}});
const pairPlan={...plan,indexes:['europepmc','trials']};
test('registration result references lead to a scoped second paper query within the two-page budget',async()=>{
 const urls=[];
 const {sources,receipts}=await search(pairPlan,{authorize,fetchImpl:async url=>{
  const u=new URL(url);urls.push(u);
  if(u.hostname==='clinicaltrials.gov'){
   assert.match(u.searchParams.get('filter.advanced'),/2023-01-01, 2025-12-31/);
   const result=u.searchParams.get('query.term').includes('AREA[ReferenceType]RESULT');
   return json({totalCount:result?1:40,studies:[result?linkedRecord('NCT12345678','435'):linkedRecord('NCT12345679','333','DERIVED')]});
  }
  const q=u.searchParams.get('query');
  assert.match(q,/FIRST_PDATE:\[2023-01-01 TO 2025-12-31\]/);
  if(!q.includes('EXT_ID:'))return page([{...article(777),title:'Acupuncture for depression'}],{hitCount:40,nextCursorMark:'A'});
  assert.match(q,/TITLE_ABS:"acupuncture"/);assert.match(q,/TITLE_ABS:"depression"/);
  assert.match(q,/SRC:MED AND \(EXT_ID:435 OR EXT_ID:333\)/);
  return page(['435','333'].map(id=>({...article(id),title:'Acupuncture for depression'})));
 }});
 assert.equal(urls.length,4);
 assert.ok(urls.reduce((n,u)=>n+Number(u.searchParams.get('pageSize')),0)<=40);
 assert.deepEqual(receipts.map(r=>r.requests.length),[2,2]);
 assert.ok(receipts.every(r=>r.queries.length===2&&r.pages===2&&r.total===40));
 assert.ok(sources.some(s=>s.pmid==='435'));
 assert.ok(sources.some(s=>s.pmid==='333'));
});

test('a registry reference cannot override the original topic, date, type or PMID',async()=>{
 const calls=[];
 const {sources,receipts}=await search({...pairPlan,designs:['rct']},{authorize,fetchImpl:async url=>{
  const u=new URL(url);calls.push(u);
  if(u.hostname==='clinicaltrials.gov')return json({totalCount:4,studies:['101','102','103','104'].map(id=>linkedRecord('NCT00000'+id,id))});
  if(!u.searchParams.get('query').includes('EXT_ID:'))return page([]);
  const good=id=>({...article(id),title:'Acupuncture for depression'});
  return page([article(101),{...good(102),firstPublicationDate:'2026-01-01'},
   {...good(103),pubTypeList:{pubType:['Review']}},good(104),good(105)]);
 }});
 assert.equal(calls.length,4);
 assert.deepEqual(sources.filter(r=>r.index==='europepmc').map(r=>r.pmid),['104']);
 assert.equal(receipts[0].status,'partial');
 assert.equal(receipts[0].omitted,4);
 assert.equal(receipts[1].duplicates,4);
 assert.equal(receipts[1].returned,4);
 assert.match(receipts[0].queries[1],/Randomized Controlled Trial/);
});

test('a failed PMID lookup preserves the original batch and cannot outlive its authorization',async()=>{
 for(const revoke of [false,true]){
  let allowed=true,requests=0;
  const run=search(pairPlan,{authorize:async()=>allowed,fetchImpl:async url=>{
   requests++;
   if(url.includes('clinicaltrials.gov'))return json({totalCount:1,studies:[linkedRecord('NCT12345678','435')]});
   if(new URL(url).searchParams.get('query').includes('EXT_ID:'))return new Response('unavailable',{status:503});
   if(revoke)allowed=false;
   return page([{...article(333),title:'Acupuncture for depression'}]);
  }});
  if(revoke){
   await assert.rejects(run,/HUB_NETWORK_DISABLED/);assert.equal(requests,3);
  }else{
   const {receipts,sources}=await run;
   assert.equal(receipts[0].status,'partial');
   assert.deepEqual(receipts[0].stages.map(r=>r.status),['complete','failed']);
   assert.equal(receipts[0].requests[1].status,503);
   assert.equal(sources[0].pmid,'333');
   assert.equal(requests,4);
  }
 }
});

test('a PubMed-only paper scope checks returned IDs before EFetch and never adds Europe PMC',async()=>{
 const urls=[];
 const {receipts}=await search({...plan,indexes:['pubmed','trials']},{authorize,fetchImpl:async url=>{
  const u=new URL(url);urls.push(u);
  if(u.hostname==='clinicaltrials.gov')return json({totalCount:1,studies:[linkedRecord('NCT12345678','435')]});
  const targeted=u.searchParams.get('term')?.includes('435[PMID]');
  return json({esearchresult:targeted?{count:'1',idlist:['999']}:{count:'0',idlist:[]}});
 }});
 assert.equal(urls.length,4);
 assert.ok(urls.every(u=>u.hostname==='clinicaltrials.gov'||u.hostname==='eutils.ncbi.nlm.nih.gov'&&u.pathname.endsWith('esearch.fcgi')));
 assert.equal(receipts[0].reason,'RESEARCH_INDEX_ID');
 assert.match(receipts[0].queries[1],/435\[PMID\]/);
 assert.match(receipts[0].queries[1],/2023\/01\/01:2025\/12\/31/);
});

test('remove encoded emphasis tags without swallowing scientific comparisons',async()=>{
 const row={...article(123),title:'&lt;i&gt;Needling&lt;/i&gt; for insomnia',abstractText:'A < 3 and B > 1.'};
 const result=await search({...plan,limit:1},{authorize,fetchImpl:async()=>page([row])});
 assert.equal(result.sources[0].title,'Needling for insomnia');
 assert.equal(result.sources[0].text,row.abstractText);
});

const singleRCT={...plan,designs:['rct'],limit:5};
const trials=(start,count)=>Array.from({length:count},(_,i)=>article(start+i));
test('single-index RCT title review reads its 20-record budget once, without requiring an unused cursor',async()=>{
 const sizes=[];
 const {sources,receipts:[receipt]}=await search(singleRCT,{authorize,fetchImpl:async url=>{
  const params=new URL(url).searchParams,size=Number(params.get('pageSize'));
  sizes.push(size);
  return page(trials(1,size),{hitCount:29});
 }});
 assert.deepEqual(sizes,[20]);assert.equal(receipt.status,'complete');
 assert.equal(receipt.requests.length,1);assert.equal(receipt.matchedButUnread,9);
 assert.deepEqual(sources.map(s=>s.pmid),trials(1,20).map(s=>s.id));
});
test('single-index RCT preserves short-page cursors and title-to-abstract fallback',async()=>{
 for(const exhausted of [true,false]){
  const urls=[];
  const {receipts:[r]}=await search(singleRCT,{authorize,fetchImpl:async url=>{
   urls.push(new URL(url).searchParams);
   return urls.length===1?page(trials(1,3),exhausted?{}:{hitCount:8,nextCursorMark:'next'}):page(trials(4,5),{hitCount:8});
  }});
  assert.deepEqual(urls.map(u=>u.get('pageSize')),['20','10']);
  assert.equal(urls[1].get('cursorMark'),exhausted?null:'next');
  assert.equal(r.scope,exhausted?'title-then-abstract':'title');
  assert.equal(r.returned,8);
 }
});
test('only size overflow may fall back to smaller RCT pages with fresh authorization',async()=>{
 for(const failure of ['size','revoked','http']){
  const sizes=[];
  const pending=search(singleRCT,{authorize:async()=>failure!=='revoked'||sizes.length===0,fetchImpl:async url=>{
   const params=new URL(url).searchParams;
   sizes.push(Number(params.get('pageSize')));
   if(sizes.length===1)return failure==='http'?new Response(null,{status:503}):json({payload:'x'.repeat(2097153)});
   return page(trials(params.has('cursorMark')?11:1,10),{hitCount:20,nextCursorMark:'page2'});
  }});
  if(failure==='revoked')await assert.rejects(pending,{code:'HUB_NETWORK_DISABLED'});
  else{
   const {receipts:[r]}=await pending;
   assert.equal(r.returned,failure==='size'?20:0);
   assert.equal(r.requests.length,sizes.length);
  }
  assert.deepEqual(sizes,failure==='size'?[20,10,10]:[20]);
 }
});

test('control design recovers a transient first index GET once, with both receipts and fresh access',async()=>{
 const trial={...plan,designs:['rct'],limit:1,controlDesign:true};
 let urls=[],reads=0;
 const verify=async()=>{reads++;return true;};
 const a=await search(trial,{authorize:verify,fetchImpl:async u=>{urls.push(u);return urls.length===1?new Response('',{status:503}):page([article(1)]);}});
 assert.equal(a.sources.length,1);assert.equal(urls.length,2);assert.equal(urls[0],urls[1]);
 assert.deepEqual(a.receipts[0].requests.map(r=>r.status),[503,200]);
 assert.ok(reads>=5);
 for(const [controlDesign,status,expected] of [[true,403,1],[true,429,1],[true,502,2],[false,503,1],[true,301,1]]){
  let n=0;
  const b=await search({...trial,controlDesign},{authorize,fetchImpl:async()=>{n++;return new Response('',{status});}});
  assert.equal(n,expected);assert.equal(b.receipts[0].status,'failed');
 }
 let calls=0;
 await assert.rejects(search(trial,{authorize:async()=>!calls,fetchImpl:async()=>{calls++;throw Object.assign(Error(),{code:'ECONNRESET'});}}),/HUB_NETWORK_DISABLED/);
 assert.equal(calls,1);
});
