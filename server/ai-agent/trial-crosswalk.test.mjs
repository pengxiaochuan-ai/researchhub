import {test} from 'node:test';
import assert from 'node:assert/strict';
import {researchQuestion,openResearchTopic} from './research-question.mjs';
import {searchResearchIndexes} from './research-index.mjs';
import {trialCrosswalk,renderTrialCrosswalk,prioritizeLinks,registryPublications} from './trial-crosswalk.mjs';
import {issuerOverview,withIssuerOverviews} from './guideline-source.mjs';
import {routeSkillTask} from './skill-routing.mjs';
import {reviewOffers} from './research-review-route.mjs';
import {smartModelStep} from './smart-search-runtime.mjs';

const registration={id:'W4',index:'trials',coverage:'registry',recordId:'NCT01234567',url:'https://clinicaltrials.gov/study/NCT01234567',publications:[{pmid:'123',type:'RESULT'},{pmid:'987',type:'DERIVED'}]};
const article={id:'W1',pmid:'123',coverage:'abstract',doi:'10.1017/EXAMPLE',text:'Trial registration NCT01234567.'};
test('recognise combined registration requests without dropping restrictions or absorbing RCT papers',()=>{
 const plan=researchQuestion('同时查询针灸治疗抑郁症的论文与临床试验，追查相同登记号。');
 assert.deepEqual(plan.indexes,['europepmc','trials']);
 assert.equal(plan.terms.length,2);
 assert.deepEqual(researchQuestion('查找针灸治疗抑郁症的随机对照临床试验论文').indexes,['europepmc']);
 assert.ok(researchQuestion('查找针灸治疗抑郁症的论文与临床试验，仅限成人').clarification);
 assert.equal(researchQuestion('本课题的针灸治疗抑郁症论文和临床试验'),null);
});
test('one ID may link several publications without merging their study samples',()=>{
 const other={...article,id:'W2',pmid:'444',text:'NCT01234567 and NCT91234567 are mentioned.'};
 const third={...article,id:'W3',pmid:'555',text:'XNCT01234567; NCT012345678.'};
 const x=trialCrosswalk([registration,article,other,third]);
 assert.equal(x.groups[0].links.length,2);
 assert.equal(x.groups[0].links[0].ref,'RESULT');
 assert.equal(x.groups[0].links[1].ref,null);
 assert.equal(x.groups[1].registration,null);
 assert.deepEqual(x.unlinked.map(p=>p.id),['W3']);
 const text=renderTrialCrosswalk(x);
 for(const s of ['PMID 123','DOI 10.1017/EXAMPLE','登记自动关联','不能重复计入','本批未读到对应登记'])assert.ok(text.includes(s));
});
test('an abstract reference is not a registration, unsafe identifiers and background refs are not evidence',()=>{
 const refs=registryPublications({referencesModule:{references:[{type:'BACKGROUND',pmid:'444'},{type:'RESULT',pmid:'3,4'},{type:'DERIVED',pmid:'123'},{type:'RESULT',pmid:'123'}]}});
 assert.deepEqual(refs,[{type:'RESULT',pmid:'123'}]);
 for(const row of [{...registration,url:'https://not.example/'},{...registration,recordId:'NCT99999999'}]){
  assert.match(renderTrialCrosswalk(trialCrosswalk([row,article])),/未核实相同登记号/);
 }
 const rows=[{...article,id:'W2',pmid:'3434',text:'unrelated'},registration,article];
 prioritizeLinks(rows);
 assert.equal(rows[0].id,'W1');
 assert.equal(rows[1].id,'W4');
});
test('reads only typed publication links from clinicaltrials.gov',async()=>{
 const study={protocolSection:{identificationModule:{nctId:registration.recordId,briefTitle:'Acupuncture for depression'},referencesModule:{references:[...registration.publications,{type:'BACKGROUND',pmid:'220'}]}}};
 const plan={terms:[['acupuncture'],['depression']],indexes:['trials'],date:null,designs:[],limit:3};
 const r=await searchResearchIndexes(plan,{authorize:async()=>true,fetchImpl:async url=>{
  assert.match(new URL(url).searchParams.get('fields'),/ReferencesModule/);
  return Response.json({totalCount:1,studies:[study]});
 }});
 assert.deepEqual(r.sources[0].publications,registration.publications);
});
test('guide candidate is a publisher link only, never promoted to already read evidence',()=>{
 const url='https://www.nice.org.uk/guidance/NG123/resources/summary.pdf';
 const items=withIssuerOverviews([{url,text:'snippet'},{url,text:'snippet'}]);
 assert.equal(items[0].text,'');
 assert.equal(items[0].url,'https://www.nice.org.uk/guidance/ng123');
 assert.equal(items[0].derivedFrom,url);
 assert.equal(items.filter(s=>s.coverage==='publisher-link').length,1);
 for(const u of [url.replace('uk/','uk.example/'),url.replace('https:','http:'),url.replace('NG123','foo'),url.replace('www.','user@www.')])assert.equal(issuerOverview(u),null);
 const state={readResults:new Map(),sources:items};
 const q='查询某个主题的 NICE 指南的发布日期和替代版本';
 assert.deepEqual(smartModelStep(q,[],state,true).tools.map(t=>t.function.name),['hub_public_webfetch']);
 assert.deepEqual(smartModelStep(q,[],state,false).tools,[]);
});
test('new public topics require positive network intent; no consent inferred from a missed lookup',()=>{
 const text='阻力训练与跌倒风险的研究现状怎样？证据缺口和研究机会有哪些？';
 const route=(text,enabled)=>routeSkillTask({context:{kind:'hub'},text,networkIntent:{schema:'hub-network-intent.v1',enabled},smartSearchEnabled:true,researchDesignEnabled:true,researchReviewEnabled:true});
 assert.equal(route(text,true).mode,'hub-smart-search');
 assert.notEqual(route(text,false).mode,'hub-smart-search');
 const offer=q=>reviewOffers([{id:'u',role:'user',content:q}],[{userMessageId:'u',status:'failed',errorMessage:'HUB_TOPIC_EMPTY'}]).get('u');
 assert.equal(offer(text)?.webTopic,true);
 for(const p of ['仅限本领域','不要外检','本课题','有病案号','仅限','我的患者','附件中','请用这批文献']) {
  assert.equal(openResearchTopic(p+text),false,p);
  assert.equal(offer(p+text),undefined,p);
 }
});

test('a two-record limit retains a verified pair even if papers and registrations arrive in reverse order',async()=>{
 const {selectPapers}=await import('./research-review.mjs');
 const paper=pmid=>({...article,id:'paper-'+pmid,index:'europepmc',title:'Acupuncture for depression',url:'https://example.org/'+pmid,text:'Patients received acupuncture or sham acupuncture.',pmid,doi:''});
 const record=(id,pmid)=>({...registration,id,recordId:id,title:'Acupuncture for depression',url:'https://clinicaltrials.gov/study/'+id,publications:[{type:'RESULT',pmid}]});
 const rows=[paper('123'),paper('456'),record('NCT01234568','456'),record('NCT01234567','123')];
 const {sources}=selectPapers(rows,{limit:2,indexes:['europepmc','trials']});
 const {groups,unlinked}=trialCrosswalk(sources);
 assert.equal(groups.length,1);
 assert.equal(groups[0].links.length,1);
 assert.equal(groups[0].links[0].ref,'RESULT');
 assert.equal(unlinked.length,0);
 const withMetadata=[rows[0],{...rows[1],coverage:'metadata'},...rows.slice(2)];
 const next=selectPapers(withMetadata,{limit:2,indexes:['europepmc','trials']});
 assert.equal(next.sources[0].coverage,'abstract');
 assert.equal(trialCrosswalk(next.sources).groups[0].links[0].pmid,'123');
});

test('a result link without a readable abstract cannot trigger a synthesis',async()=>{
 const {runResearchReview}=await import('./research-review.mjs');
 const query='同时查询针灸治疗抑郁症的论文与临床试验，追查相同登记号。';
 const plan=researchQuestion(query);
 const sources=[{...article,id:'paper',index:'europepmc',title:'Acupuncture for depression',coverage:'metadata',url:'https://example.org/123'},
  {...registration,id:registration.recordId,title:'Acupuncture for depression'}];
 await assert.rejects(runResearchReview({query,taskPlan:{plan,frozen:false},networkEnabled:true,
  authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:24576,
  search:async()=>({sources,receipts:plan.indexes.map(index=>({index,status:'complete',total:1,returned:1}))}),
  synthesize:async()=>assert.fail('no model request without an abstract')}),/RESEARCH_NO_ABSTRACT/);
});

test('a typed results publication takes precedence over an equally readable automatic link',()=>{
 const paper={...article,pmid:'987',id:'W2',text:'An unrelated citation.'};
 const rows=[paper,registration,article];
 prioritizeLinks(rows);
 assert.equal(rows[0].pmid,'123');
 assert.equal(trialCrosswalk(rows).groups[0].links[0].ref,'RESULT');
});

test('a population ending in 病 before 患者 does not denote private records',()=>{
 const route=(text,enabled)=>routeSkillTask({context:{kind:'hub'},text,networkIntent:{schema:'hub-network-intent.v1',enabled},smartSearchEnabled:true,researchDesignEnabled:true,researchReviewEnabled:true});
 for(const term of ['慢性肾脏病患者的生活质量研究到哪一步了？','牙周病患者的长期复诊研究现状如何？','糖尿病患者运动干预研究到了什么程度？']){
  assert.equal(openResearchTopic(term),true,term);
  assert.equal(route(term,true).mode,'hub-smart-search');
  assert.notEqual(route(term,false).mode,'hub-smart-search');
  for(const p of ['患者张某，','某位糖尿病患者，','糖尿病患者的病历，','本院病患','我的患者','仅用本库','我院','不要联网','病患者编号，','病患王某，','这位病患者，']){
   assert.equal(openResearchTopic(p+term),false,p);
  }
 }
});
