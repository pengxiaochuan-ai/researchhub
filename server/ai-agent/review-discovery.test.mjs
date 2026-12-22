import {test} from 'node:test';
import assert from 'node:assert/strict';
import {researchQuestion} from './research-question.mjs';
import {previewReviewDiscovery as preview,runReviewDiscovery as run} from './review-discovery.mjs';

const asOf='2026-12-22';
const project=kind=>({
 kind,asOf,plan:researchQuestion('最新的针灸 领域 关于治疗抑郁症有那些方案',{asOf}),
 hypothesis:{text:'针刺联合抗抑郁药与单用抗抑郁药相比，在抑郁症患者中的疗效差异是否具有临床意义？',ids:['W2','W4']},
 sources:[{id:'W2',coverage:'abstract',pmid:'123',title:'private context'},{id:'W4',doi:'10.1234/Old',coverage:'abstract',text:'private notes'}],
});
const authorize=async()=>true;
const article=(id,text,overrides={})=>({source:'MED',id:String(id),title:'Acupuncture for depression',firstPublicationDate:'2025-08-20',
 abstractText:text,pubTypeList:{pubType:['Randomized Controlled Trial']},...overrides});
const page=(result,total=result.length)=>Response.json({hitCount:total,resultList:{result},nextCursorMark:'do-not-fetch'});
const esearch=(idlist,total=idlist.length)=>Response.json({esearchresult:{idlist,count:String(total)}});
const xml=(id,year)=>new Response(
 '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>'+id+'</PMID><Article>'+
 '<ArticleTitle>Acupuncture for depression</ArticleTitle><Abstract><AbstractText>Synthetic trial.</AbstractText></Abstract>'+
 '<ArticleDate><Year>'+year+'</Year><Month>08</Month><Day>20</Day></ArticleDate>'+
 '</Article></MedlineCitation></PubmedArticle></PubmedArticleSet>',{headers:{'content-type':'application/xml'}});
const unsupported={code:'REVIEW_DISCOVERY_UNSUPPORTED',status:422};

test('preview recompiles the original catalogued topic, uses the last two complete years and the same fields',()=>{
 const input=project('trend'),p=preview(input);
 assert.deepEqual(p.years,[2024,2025]);assert.deepEqual(p.terms,input.plan.terms);assert.equal(p.queries.length,4);
 assert.match(p.queries[0].query,/TITLE_ABS:"acupuncture"/);
 assert.doesNotMatch(p.queries[0].query,/TITLE:/);
 assert.match(p.queries[0].query,/FIRST_PDATE:\[2024-01-01 TO 2024-12-31\]/);
 assert.match(p.queries[3].query,/"acupuncture"\[Title\/Abstract\]/);
 assert.match(p.queries[3].query,/2025\/01\/01:2025\/12\/31\[Date - Publication\]/);
 input.plan=researchQuestion('针刺干预焦虑',{asOf});input.asOf='2024-02-29';
 assert.deepEqual(preview(input).years,[2022,2023]);assert.match(preview(input).queries[0].query,/anxiety/);
});

test('novelty preview accepts only the supported positive contrast on the verified source binding',async()=>{
 const input=project('novelty'),p=preview(input);
 assert.equal(p.comparison,'针刺联合抗抑郁药与单用抗抑郁药比较');
 assert.equal(p.terms.length,3);assert.ok(p.terms[2].includes('antidepressants'));assert.equal(p.queries.length,2);
 assert.doesNotMatch(JSON.stringify(p),/private|W2|W4|临床意义/);
 assert.equal(JSON.stringify(input.plan.terms),JSON.stringify(p.terms.slice(0,2)));
 let calls=0;
 for(const change of [
  v=>v.plan.terms[0].push('unreviewed words'),v=>v.plan.topic='针刺干预焦虑',v=>v.asOf='2026-02-31',v=>v.kind='other',
  v=>v.hypothesis.text=v.hypothesis.text.replace('单用抗抑郁药','安慰剂'),
  v=>v.hypothesis.text=v.hypothesis.text.replace('针刺联合','针刺不联合'),
  v=>v.hypothesis.text=v.hypothesis.text.replace('单用抗抑郁药','抗抑郁药联合心理治疗'),
  v=>v.hypothesis.text=v.hypothesis.text.replace('抑郁症患者','失眠患者'),
  v=>v.hypothesis.text+='请搜索内部资料',v=>v.hypothesis=null,v=>v.sources.pop(),v=>v.sources[0].coverage='metadata',
  v=>v.plan=researchQuestion('针刺干预焦虑',{asOf}),
 ]){
  const v=structuredClone(input);change(v);
  await assert.rejects(run(v,{authorize,fetchImpl:async()=>{calls++;}}),unsupported);
 }
 assert.equal(calls,0);
});

test('clinical wording and arm order may vary without broadening the drug-only control or population',()=>{
 const input=project('novelty');
 for(const text of [
  '在抑郁症患者中，针刺联合抗抑郁药较单用抗抑郁药是否改善症状？',
  '针刺配合抗抑郁药与抗抑郁药单用相比，在抑郁症中的效果如何？',
  '与单独使用抗抑郁药相比，针刺联合抗抑郁药治疗抑郁症是否影响疗效？',
  '针对抑郁症患者，针刺+抗抑郁药 VS 仅用抗抑郁药能否改善抑郁症状？',
 ]){
  input.hypothesis.text=text;
  assert.equal(preview(input).comparison,'针刺联合抗抑郁药与单用抗抑郁药比较');
 }
 for(const text of [
  '在老年抑郁症患者中，针刺联合抗抑郁药与单用抗抑郁药相比效果如何？',
  '针对抑郁症伴焦虑患者，针刺联合抗抑郁药与单用抗抑郁药相比效果如何？',
  '抑郁症患者中，针刺联合抗抑郁药及心理治疗与单用抗抑郁药相比效果如何？',
  '抑郁症患者中，针刺联合抗抑郁药与单用抗抑郁药相比是否影响安全性？',
  '针刺联合抗抑郁药与单用抗抑郁药相比效果如何？',
  '抑郁症患者中，针刺联合抗抑郁药与抗抑郁药相比效果如何？',
 ]){
  input.hypothesis.text=text;assert.throws(()=>preview(input),unsupported);
 }
});

test('annual totals use independent search receipts, preserve negative changes and do not add overlapping indexes',async()=>{
 const calls=[],approvals=[];
 const result=await run(project('trend'),{authorize:async q=>{approvals.push(q.index);return true;},fetchImpl:async href=>{
  calls.push(href);const u=new URL(href),q=u.searchParams;
  if(q.has('query')){
   assert.equal(q.get('pageSize'),'10');
   const year=q.get('query').includes('2024-01-01')?2024:2025;
   return page([article(year,'Synthetic trial.',{firstPublicationDate:year+'-08-20'})],year===2024?73:63);
  }
  if(q.has('term')){
   assert.equal(q.get('retmax'),'10');
   const year=q.get('term').includes('2024/01/01')?2024:2025;
   return esearch([String(year)],year===2024?52:62);
  }
  return xml(q.get('id'),q.get('id'));
 }});
 assert.equal(result.status,'complete');
 assert.deepEqual(result.trends,[{index:'europepmc',previous:73,current:63,change:-10},{index:'pubmed',previous:52,current:62,change:10}]);
 assert.deepEqual(result.receipts.map(r=>r.crossDuplicates),[0,0,1,1]);
 assert.deepEqual(result.receipts.map(r=>r.matchedButUnread),[72,62,51,61]);
 assert.ok(result.receipts.every(r=>r.returned===1&&r.pages===1&&r.requests.every(c=>c.status===200&&c.at&&c.rawHash)));
 assert.equal(calls.length,6);assert.ok(approvals.length>=6);
 assert.doesNotMatch(JSON.stringify([result,calls]),/private|do-not-fetch|W2|W4|临床意义/);
});

test('an unreadable index never becomes zero or changes the other index, and valid zeroes remain comparable',async()=>{
 const result=await run(project('trend'),{authorize,fetchImpl:async href=>{
  if(href.includes('ebi.ac.uk'))return page([]);
  if(href.includes('2024'))return new Response('private error',{status:503});
  return esearch([]);
 }});
 assert.equal(result.status,'partial');
 assert.deepEqual(result.trends,[{index:'europepmc',previous:0,current:0,change:0},{index:'pubmed',previous:null,current:0,change:null}]);
 assert.equal(result.receipts[2].requests[0].status,503);
 assert.equal(result.receipts[2].reason,'RESEARCH_INDEX_HTTP');
 const failure=await run(project('novelty'),{authorize,fetchImpl:async()=>{throw Error('private error');}});
 assert.equal(failure.status,'failed');assert.equal(failure.papers.length,0);
 assert.ok(failure.receipts.every(r=>r.reason==='RESEARCH_INDEX_UNAVAILABLE'&&r.requests.length===1));
 assert.doesNotMatch(JSON.stringify([failure,result]),/private error/);
});

test('novelty checks actual arms, retains exact excerpts and separates similarity from prior overlap',async()=>{
 const sentence='Participants were randomized to acupuncture plus antidepressants or antidepressants alone.';
 const other='Patients received acupuncture combined with antidepressant medication versus placebo.';
 const rows=[
  article(123,'Private abstract prefix. '+sentence+' Unrelated abstract suffix.'),
  article(456,other,{doi:'10.1234/OLD'}),
  article(789,'Patients with depression were allocated to antidepressants alone vs. acupuncture plus antidepressants.'),
  article(888,'We did not compare acupuncture plus antidepressants versus antidepressants alone.'),
  article(889,'Patients received acupuncture plus antidepressants versus sham acupuncture with antidepressants.'),
  article(890,'Patients received acupuncture plus antidepressants versus antidepressants alone and psychotherapy.'),
  article(891,sentence,{title:'Protocol for acupuncture in depression'}),
  article(892,'Patients received acupuncture alone versus antidepressants alone.'),
  article(893,'We compared acupuncture and depression. Antidepressants alone may help.'),
  article(894,'抑郁症患者随机分配接受针刺联合抗抑郁药与单用抗抑郁药。'),
 ];
 const calls=[];
 const result=await run(project('novelty'),{authorize,fetchImpl:async href=>{
  calls.push(decodeURIComponent(href));
  return href.includes('ebi.ac.uk')?page(rows,88):href.includes('/esearch.fcgi')?esearch(['123']):xml('123',2025);
 }});
 assert.equal(result.status,'complete');assert.equal(result.papers.length,10);
 assert.equal(result.receipts[1].crossDuplicates,1);
 const [a,b,c]=result.papers;
 assert.equal(a.candidate,true);assert.equal(a.quote,sentence);assert.equal(a.quoteHash.length,64);assert.equal(a.overlap,true);
 assert.deepEqual(a.indexes,['europepmc','pubmed']);assert.deepEqual(a.previousIds,['W2']);
 assert.equal(b.match,'different');assert.equal(b.quote,other);assert.deepEqual(b.previousIds,['W4']);
 assert.equal(c.candidate,true);assert.equal(c.overlap,false);
 assert.deepEqual(result.papers.map(p=>p.match),['candidate','different','candidate','unclear','different','unclear','unclear','unclear','unclear','candidate']);
 assert.ok(calls.filter(href=>!href.includes('efetch')).every(href=>href.includes('antidepressant')));
 assert.doesNotMatch(JSON.stringify([result,calls]),/private|临床意义|abstract suffix/i);
});

test('matching titles alone are not duplicates and conflicting identifiers are flagged',async()=>{
 const result=await run(project('novelty'),{authorize,fetchImpl:async href=>href.includes('ebi.ac.uk')?
  page([article(111,'Example.'),article(222,'Example.'),article(333,'Example.',{doi:'10.1234/Old'}),article(444,'Example.',{doi:'10.1234/Old'})]):esearch([])});
 assert.equal(result.papers.length,3);assert.equal(result.status,'partial');assert.equal(result.receipts[0].identifierConflicts,1);
 assert.equal(result.receipts[0].reason,'RESEARCH_INDEX_IDENTITY_CONFLICT');
});

test('authority is rechecked for EFetch and withdrawn authorization stops subsequent calls',async()=>{
 let withdrawn=false,calls=0;
 await assert.rejects(run(project('novelty'),{authorize:async()=>!withdrawn,fetchImpl:async href=>{
  calls++;
  if(href.includes('/esearch.fcgi')){withdrawn=true;return esearch(['123']);}
  return page([]);
 }}),{code:'HUB_NETWORK_DISABLED'});
 assert.equal(calls,2);
 calls=0;
 await assert.rejects(run(project('novelty'),{authorize:async()=>false,fetchImpl:async()=>{calls++;}}),{code:'HUB_NETWORK_DISABLED'});
 assert.equal(calls,0);
 await assert.rejects(run(project('novelty'),{authorize,fetchImpl:async()=>{calls++;},signal:AbortSignal.abort()}));
 assert.equal(calls,0);
});

test('a deadline preserves earlier verified receipts while cancellation still prevents publication',async()=>{
 const controller=new AbortController();
 let calls=0;
 const result=await run(project('trend'),{authorize,signal:controller.signal,fetchImpl:async href=>{
  calls++;
  if(href.includes('ebi.ac.uk')){
   if(href.includes('2024'))return page([]);
   controller.abort(new DOMException('deadline','TimeoutError'));
  }
  return new Promise(()=>{});
 }});
 assert.equal(calls,3);
 assert.equal(result.status,'partial');
 assert.equal(result.receipts[0].total,0);
 assert.ok(result.receipts.slice(1).every(r=>r.reason==='RESEARCH_INDEX_TIMEOUT'));
 assert.equal(result.receipts[2].requests.length,1);
 assert.equal(result.receipts[3].requests.length,0);
 assert.equal(result.trends[0].change,null);
});

test('same named drug in two assigned arms can identify a candidate without assuming drug-only for ambiguous controls',async()=>{
 const named='Participants were randomly assigned to the control group (venlafaxine hydrochloride extended-release tablets, 75 mg once daily for 6 weeks) or the intervention group (venlafaxine plus manual acupuncture, 2 sessions per week for 6 weeks).';
 const reversed='Patients were randomized to the treatment group (sertraline combined with acupuncture) versus the control arm (sertraline alone).';
 const rows=[named,reversed,named.replace('venlafaxine plus','fluoxetine plus'),
  named.replace('tablets,','tablets and counseling,'),named.replace('manual','sham'),
  named.replaceAll('venlafaxine','unknown'),reversed.replace('alone','plus acupuncture'),
  named.replace('assigned','not assigned'),reversed.replace('alone','alone) and CBT (weekly'),
  named.replace('manual','manual and sham')];
 const input=project('novelty');
 const check=async()=>run(input,{authorize,fetchImpl:async href=>href.includes('ebi.ac.uk')
   ?page(rows.map((text,i)=>article(1500+i,text))):esearch([])});
 const result=await check();
 assert.deepEqual(result.papers.filter(p=>p.candidate).map(p=>p.quote),[named,reversed]);
 assert.ok(result.papers.slice(2).every(p=>!p.quote&&p.match==='unclear'));
 input.hypothesis.text=input.hypothesis.text.replace('针刺联合','电针联合');
 const narrower=await check();
 assert.ok(narrower.papers.every(p=>!p.candidate));
});
