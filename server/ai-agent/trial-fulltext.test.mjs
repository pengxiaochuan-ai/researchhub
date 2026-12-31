import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrialAppraisal,abstractSignals} from './trial-fulltext.mjs';
import {matchRegister} from './trial-registry-excerpts.mjs';
import {readIndex} from './research-index-http.mjs';
import {createKnowledgeClient} from '../../src/knowledge-session.js';

const ref={sessionId:'s',messageId:'m',version:'e'.repeat(64)};
const consent={allowPublicSearch:true};
const user={tenantId:'org',studyGroupId:'g',researchProjectId:'p',accountId:'a'};
const record={pmid:'123',id:'123',source:'MED',title:'A &lt;i&gt;study&lt;/i&gt;',abstractText:'<h4>Results</h4>The pain score improved in this group.'};
const respond=(r,status=200)=>({status,headers:new Headers({'content-type':'application/json'}),body:[Buffer.from(JSON.stringify({resultList:{result:[r]}}))]});
function setup(fetcher=()=>respond(record),allow=()=>true){
 const calls=[],audit=[];
 const run=createTrialAppraisal({
  transaction:async(u,fn)=>fn({auditLog:{createMany:({data})=>audit.push(data)}}),
  snapshot:async(tx,u,r)=>{
   if(u!==user||!allow())throw Error('auth');
   return {version:ref.version,review:{rows:[{id:'W1',profile:{}}],trialEvidence:true},sources:[{id:'W1',title:'A study',url:'https://europepmc.org/article/MED/123'}]};
  },
  fetchImpl:url=>{calls.push(url);return fetcher(calls.length);}
 });
 return {run,calls,audit};
}
test('request requires exact session scope, proof and explicit public consent',async()=>{
 const {run,calls}=setup();
 for(const args of [[user,ref,{}],[user,ref,{...consent,url:'test'}],[{...user,accountId:'2'},ref,consent],[user,{...ref,version:'f'.repeat(64)},consent]])await assert.rejects(run(...args));
 assert.equal(calls.length,0);
});
test('title markup, isolated audit and transient retry with no duplicate execution',async()=>{
 const {run,calls,audit}=setup(i=>respond(record,i===1?500:200));
 const result=await run(user,ref,consent);
 assert.equal(result.rows[0].status,'abstract');assert.equal(result.rows[0].reported.length,1);
 assert.equal(calls.length,2);assert.equal(audit.length,1);
 assert.equal(audit[0].accountId,user.accountId);
 assert.ok(!JSON.stringify(audit).includes('pain score'));
 assert.ok(!calls.join('').includes('study'));
});
test('withdrawn permission blocks delivery',async()=>{
 let ok=true;
 const {run,audit}=setup(()=>{ok=false;return respond(record);},()=>ok);
 await assert.rejects(run(user,ref,consent),/auth/);assert.equal(audit.length,0);
});
test('wrong primary record never supplies evidence, failed XML keeps abstract separate',async()=>{
 for(const [row,status] of [[{...record,title:'unrelated'},'unverified'],[{...record,pmcid:'PMC812',isOpenAccess:'Y'},'unavailable']]){
  const {run}=setup(i=>respond(row,i===1?200:404));
  const result=await run(user,ref,consent);assert.equal(result.rows[0].status,status);assert.ok(!result.rows[0].fields);
 }
});
test('JATS destination is fixed and queries are rejected',async()=>{
 for(const suffix of ['PMC2/fullTextXML?next=b','PMC2/fullTextXML/more','abc/fullTextXML']){
  await assert.rejects(readIndex(new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/'+suffix),{}),/DESTINATION/);
 }
});
test('outcome time alone and ambiguous registration never supply a planned outcome',()=>{
 assert.deepEqual(abstractSignals('<h4>Methods</h4>Samples collected after two weeks.').reported,[]);
 const records=[{identifier:'ChiCTR-IPR-12345'}];
 assert.equal(matchRegister({abstractText:'ChiCTR-IPR-12345'},records),records[0]);
 assert.equal(matchRegister({abstractText:'ChiCTR-IPR-123456'},records),null);
 assert.equal(matchRegister({abstractText:'ChiCTR-IPR-12345 ChiCTR-IPR-67890'},records),null);
});
test('trial appraisal client limits method, key, and transmits the current project scope',async()=>{
 const calls=[];
 const c=createKnowledgeClient({scope:()=>user,fetchImpl:async(url,init)=>{calls.push(init);return Response.json({});}});
 const path='/sessions/s/trial-fulltext/m/'+ref.version;
 await c.post(path,consent);
 await assert.rejects(c.get(path));await assert.rejects(c.post(path+'?key=a',consent));
 assert.equal(calls.length,1);assert.equal(calls[0].headers['X-Research-Project-Id'],'p');
});

test('no NCBI grant never dispatches a manuscript lookup',async()=>{
 const {run,calls}=setup(()=>respond({...record,pmcid:'PMC811',isOpenAccess:'N'}));
 assert.equal((await run(user,ref,consent)).rows[0].status,'abstract');
 assert.equal(calls.length,1);
});

test('treatment completion denotes a timepoint, results determine observed attrition clues',()=>{
 const title='<h4>Methods</h4>Symptoms were measured at treatment completion.';
 const attrition=s=>abstractSignals(s).domains.find(d=>d.key==='missing');
 assert.equal(attrition(title).quote,undefined);
 const item=attrition(title+' Drop-out rate was planned.<h4>Results</h4>There were no drop-outs in either group.');
 assert.equal(item.quote,'There were no drop-outs in either group.');
 assert.match(item.reason,/未脱落/);
});

test('arm-level attrition includes dropped off and exclusions without treating screening as loss',()=>{
 const find=s=>abstractSignals(s).domains.find(d=>d.key==='missing');
 for(const term of ['dropped off','dropped out','were excluded'])
  assert.equal(find('The comparator group had 20 cases and 2 cases '+term+'.').assessment,'需关注');
 assert.equal(find('Participants with recent surgery were excluded before screening.').assessment,'依据不足');
});

test('paired statistical inequalities survive inline markup, adjacent text and section breaks',()=>{
 const r=abstractSignals('<h4>Results</h4>The pain score decreased (<i>P</i><0.05), but quality of life did not (<i>P</i>>0.05).<h4>Conclusion</h4>Explore further.');
 assert.equal(r.reported[0].quote,'The pain score decreased (P<0.05), but quality of life did not (P>0.05).');
});

test('private PDF permission checks only return this session bibliography and audit access without egress',async()=>{
 const {run,calls,audit}=setup();
 const input={localPdf:true};
 for(const body of [{...consent,...input},{...input,file:'private'},{...input,pmid:'123'},{localPdf:1}])
  await assert.rejects(run(user,ref,body));
 await assert.rejects(run({...user,accountId:'other'},ref,input));
 await assert.rejects(run(user,{...ref,version:'f'.repeat(64)},input));
 const v=await run(user,ref,input);
 assert.deepEqual(v,{version:ref.version,rows:[{id:'W1',pmid:'123',title:'A study',doi:undefined}]});
 assert.equal(audit.length,1);
 assert.deepEqual(audit[0].meta.articles,[{pmid:'123'}]);
 assert.equal(audit[0].meta.mode,'localPdf');
 assert.equal(calls.length,0);
});

test('transient open XML error uses one authorized same-article NCBI lookup, not a manuscript or cross-record',async()=>{
 const row={...record,isOpenAccess:'Y',pmcid:'PMC812'};
 for(const kind of ['ok','wrong-id','manuscript','no-grant','corrupt']){
  const calls=[];
  const xml='<pmc-articleset><article><front><article-meta><article-id pub-id-type="pmid">'+(kind==='wrong-id'?'321':'123')+'</article-id><article-id pub-id-type="pmcid">PMC812</article-id>'+
    (kind==='manuscript'?'<article-id pub-id-type="manuscript-id">ABC121</article-id>':'')+
    '</article-meta></front><body><sec><title>Methods</title><p>Participants were allocated randomly to two groups.</p></sec></body></article></pmc-articleset>';
  const run=createTrialAppraisal({
   transaction:async(u,fn)=>fn({auditLog:{createMany:()=>{}}}),
   snapshot:async()=>({ncbiAllowed:kind!=='no-grant',version:ref.version,review:{rows:[{id:'W1',profile:{}}],trialEvidence:true},sources:[{id:'W1',title:'A study',url:'https://europepmc.org/article/MED/123'}]}),
   fetchImpl:url=>{
    calls.push(url);if(calls.length===1)return respond(row);
    if(url.includes('ebi.ac.uk')&&kind!=='corrupt')return respond({},503);
    return {status:200,headers:new Headers({'content-type':'application/xml'}),body:[Buffer.from(kind==='corrupt'?'bad':xml)]};
   }
  });
  const data=await run(user,ref,consent);
  assert.equal(data.rows[0].status,kind==='ok'?'fulltext':'unavailable');
  assert.equal(calls.length,kind==='corrupt'?2:3);
  if(kind==='no-grant'||kind==='corrupt')assert(!calls.some(s=>s.includes('ncbi.nlm.nih.gov')));
  else assert.equal(calls[2],'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=812&retmode=xml');
 }
});
