import test from 'node:test';
import assert from 'node:assert/strict';
import {researchRequest,researchTool,researchRecord} from './public-research-search.mjs';
import {runSmartSearch} from './smart-search-runtime.mjs';
import {assertGroundingReceipt} from './smart-search-grounding.mjs';
import {fetchPublicPage} from './public-web-fetch.mjs';

const args={condition:'depression',intervention:'acupuncture'};
const name='hub_public_trials',query='请检索针灸与抑郁症相关的公开临床注册记录，列出一项注册号与题名。';
test('index searches are explicit, limited to public terms and cannot send a free-form URL or secret',()=>{
 assert.equal(researchTool(query).function.name,name);
 assert.equal(researchTool('打开 https://example.org/ 的论文'),null);
 assert.equal(researchTool('查找论文').function.name,'hub_public_papers');
 for(const a of [{...args,site:'http://other.test'}, {...args,intervention:'user@us'}, {...args,condition:'subject 148867210'}, {...args,condition:'token=foo'}, {condition:'',intervention:''}]){
  assert.throws(()=>researchRequest(name,a));
 }
 assert.throws(()=>researchRecord(name,Buffer.from('{"studies":[]}'),researchRequest(name,args)),/SMART_NO_RECORD/);
 const record=researchRecord('hub_public_papers',Buffer.from(JSON.stringify({resultList:{result:[{source:'MED',id:'1234',title:'Synthetic article'}]}})));
 assert.equal(record.scope,'仅题名');assert.equal(record.url,'https://europepmc.org/article/MED/1234');
});
test('OpenCode uses the approved registry URL and delivers an independently sourced identifier and title',async()=>{
 const fixture={studies:[{protocolSection:{identificationModule:{nctId:'NCT00000001',briefTitle:'Unrelated record'}}},{protocolSection:{identificationModule:{nctId:'NCT00000000',briefTitle:'Synthetic public research registration on acupuncture and depression'}}}]};
 const readPage=async(url,options)=>fetchPublicPage(url,{...options,lookup:async()=>[{address:'1.1.1.1',family:4}],request:async()=>({status:200,headers:{'content-type':'application/json'},body:Buffer.from(JSON.stringify(fixture))})});
 let calls=0;
 const result=await runSmartSearch({tenantId:'synthetic-smart-registry',query,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,recordUsage:()=>{},readPage,providerCall:async(messages,tools)=>{
  const response={usedMock:false,usage:{promptTokens:10,completionTokens:5,totalTokens:15}};
  if(!calls++){assert.equal(tools[0].function.name,name);return{...response,content:'',toolCalls:[{id:'search',name,arguments:JSON.stringify(args)}]};}
  assert.equal(tools.length,0);
  return{...response,content:JSON.stringify({claims:[{kind:'source_fact',text:'登记题名可供核对。',sourceIds:['W1'],quotes:[{sourceId:'W1',text:'Synthetic public research registration on acupuncture and depression'}]}],limitations:'注册不代表结论。'})};
 }});
 assert.equal(calls,2);assert.equal(result.tools[0].requestedUrl,researchRequest(name,args));
 assert.match(result.text,/NCT00000000 · Synthetic public research registration on acupuncture and depression/);assert.match(result.text,/注册记录，非研究结果/);
 assert.equal(result.sources[0].url,'https://clinicaltrials.gov/study/NCT00000000');
});

const comparisonQuery='请比较两种康复方式的研究进展和证据不足，有哪些可核对的英文论文？';
const pair=['walking recovery','exercise recovery'].map((keywords,i)=>({id:'paper'+i,name:'hub_public_papers',arguments:JSON.stringify({keywords})}));
test('only a public methods comparison may batch distinct validated paper requests, once',async()=>{
 const {approveWebToolCalls}=await import('./smart-search-runtime.mjs');
 const state=()=>({indexTool:'hub_public_papers',comparePapers:true,callIds:new Set(),sources:[],searches:0});
 const first=state();
 assert.equal(approveWebToolCalls(pair,first,true).length,2);
 assert.deepEqual(first.sources.map(s=>s.id),['W1','W2']);
 assert.throws(()=>approveWebToolCalls([{...pair[0],id:'later'}],first,true));
 for(const calls of [[pair[0],{...pair[0],id:'again'}],[pair[0],{...pair[1],name:'hub_public_trials'}],[...pair,pair[0]]])
  assert.throws(()=>approveWebToolCalls(calls,state(),true));
 assert.throws(()=>approveWebToolCalls(pair,{...state(),comparePapers:false},true));
 assert.throws(()=>approveWebToolCalls(pair,state(),false));
});
for(const partial of [false,true])test(partial?'a missing record is explicit, the other paper still has an actual receipt':'a comparison records both approved reads and presents a repeated study once',async()=>{
 let calls=0;
 const readPage=async(url,o)=>o.readRecord(Buffer.from(JSON.stringify({resultList:{result:partial&&url.includes('exercise')?[]:[{source:'MED',id:'1234',title:'Synthetic walking recovery study',abstractText:'Specific measurement was discussed in this study.'}]}})));
 const result=await runSmartSearch({tenantId:'synthetic-public-comparison',query:comparisonQuery,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,recordUsage:()=>{},readPage,providerCall:async(messages,tools)=>{
  const response={usedMock:false,usage:{promptTokens:10,completionTokens:5,totalTokens:15}};
  if(!calls++)return{...response,content:'',toolCalls:pair};
  assert.equal(tools.length,0);
  assert.equal(JSON.parse(messages.at(-1).content).sources.length,1);
  return{...response,content:JSON.stringify({claims:[{kind:'source_fact',text:'检索到一篇论文。',sourceIds:['W1'],quotes:[{sourceId:'W1',text:'Synthetic walking recovery study'}]}],limitations:'不能直接比较。'})};
 }});
 assert.equal(result.tools.length,2);assert.equal(result.sources.filter(s=>s.text).length,1);
 if(partial){assert.equal(result.validation.status,'partial');assert(result.tools.some(s=>s.status==='failed'));}else assert.equal(result.sources.length,1);
});

test('open progress plus testable research directions select papers only outside restricted searches',async()=>{
 const {prefersPaperSynthesis}=await import('./public-research-search.mjs');
 for(const text of ['门诊远程康复国内外研究还有哪些问题没说清？有什么新思路值得验证？','照护者支持研究到哪一步了？还有什么有新意、可验证的研究方向？']){
  assert.equal(prefersPaperSynthesis(text),true);
  assert.equal(researchTool(text).function.name,'hub_public_papers');
  for(const p of ['查指南，','仅查本库，','我院病历，','不要联网，','用知网，','查网站，','只查近三年，','查一篇，','请检索试验登记，','https://example.org/ '])assert.equal(prefersPaperSynthesis(p+text),false,p);
 }
 assert.equal(prefersPaperSynthesis('请比较几种方法的研究进展和证据不足。'),false);
});

test('evidence queries are server scoped, exclude unsafe terms, and prioritise different reading goals',()=>{
 const tool='hub_public_papers',args={keywords:'team support fatigue'},query=slot=>researchRequest(tool,args,{synthesis:true,slot});
 assert.notEqual(query(0),query(1));
 for(const slot of [-1,2,undefined,'0'])assert.throws(()=>query(slot));
 for(const keywords of ['NAME:reader','patient id','https://site/','topic OR study','作者名','caffeine AND sleep','secret account','x '.repeat(55)])assert.throws(()=>researchRequest(tool,{keywords},{synthesis:true,slot:0}));
 for(const slot of [0,1]){
  const u=new URL(query(slot));
  assert.equal(u.origin,'https://www.ebi.ac.uk');
  assert.match(u.searchParams.get('query'),/HAS_ABSTRACT:Y/);
  assert.match(u.searchParams.get('query'),/SRC:MED/);
  assert.equal(u.searchParams.get('resultType'),'core');
 }
 const result=(rows,slot=0)=>researchRecord(tool,Buffer.from(JSON.stringify({resultList:{result:rows}})),query(slot));
 const observation={source:'MED',id:'123',title:'Team support and fatigue',abstractText:'<h4>Methods</h4><p>We observed staff.</p><h4>Results</h4>Fatigue varied.'};
 const trial={...observation,id:'124',pubTypeList:{pubType:['Randomized Controlled Trial']},title:'Team <i>support</i> and fatigue',abstractText:'<h4>Background</h4>'+('Long context. '.repeat(180))+'<h4>Methods</h4>We randomized staff.<h4>Results</h4>Fatigue did not differ.'};
 const review={...observation,id:'125',pubTypeList:{pubType:['Systematic Review']}};
 for(const bad of [{...trial,title:'Retraction: team support and fatigue'},{...trial,pubTypeList:{pubType:['Retracted Publication']}},{...trial,title:'Team support and fatigue: study protocol'},{...trial,abstractText:''},{...trial,title:'Different topic',abstractText:'Not relevant.'}]){
  assert.throws(()=>result([bad]),/SMART_NO_RECORD/);
 }
 const chosen=result([observation,review,trial]);
 assert.equal(chosen.url,'https://europepmc.org/article/MED/124');
 assert.match(chosen.text,/We randomized staff/);
 assert.match(chosen.text,/Fatigue did not differ/);
 assert.doesNotMatch(chosen.text,/<\/?[ih]/);
 assert.match(chosen.scope,/摘要/);
 assert.equal(result([trial,review],1).url,'https://europepmc.org/article/MED/125');
 assert.equal(result([observation],0).url,'https://europepmc.org/article/MED/123');
});
test('only a final English possessive can be normalised on a synthesis request',()=>{
 const search=keywords=>researchRequest('hub_public_papers',{keywords},{synthesis:true,slot:0});
 assert.equal(search("Baker's syndrome study"),search('Baker syndrome study'));
 assert.equal(search('Baker’s syndrome study'),search('Baker syndrome study'));
 for(const q of ["Baker'syndrome trial","Baker' or 'foo","patient's study","Baker's site:example.com","O'Brien trials","abc' study","Baker's's study"])assert.throws(()=>search(q));
 assert.throws(()=>researchRequest('hub_public_papers',{keywords:"Baker's syndrome"}));
});

test('isolated runtime expands one quote per paper without a new model call or change to the raw transcript',async()=>{
 const query='康复训练的研究进展如何？有哪些值得验证的新方向？';
 const reports=['Walking recovery showed improvements in function.','Exercise recovery was assessed in a review.'];
 let calls=0,reads=0;
 const result=await runSmartSearch({tenantId:'synthetic-brief-study',query,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,recordUsage:()=>{},
  readPage:async(url,o)=>{
   reads++;
   const i=Number(url.includes('exercise'));
   return o.readRecord(Buffer.from(JSON.stringify({resultList:{result:[{source:'MED',id:'123'+i,title:reports[i],abstractText:reports[i]}]}})));
  },
  providerCall:async(messages,tools)=>{
   const response={usedMock:false,usage:{promptTokens:12,completionTokens:5,totalTokens:17}};
   if(!calls++)return{...response,content:'',toolCalls:pair};
   assert.equal(tools.length,0);
   assert.match(messages[0].content,/紧凑 JSON/);
   assert.doesNotMatch(messages[0].content,/"claims"/);
   const facts=JSON.parse(messages.at(-1).content).sources.map(s=>({id:s.id,text:'可核对测量方法。',quote:reports[Number(s.id==='W2')]}));
   return{...response,content:JSON.stringify({facts,limits:{text:'未确认长期变化。',refs:['W1']},gap:{text:'还要直接比较。',refs:['W1','W2']},proposal:{text:'应预设对照及功能评价。',refs:['W2']}})};
  }});
 assert.equal(calls,2);
 assert.equal(reads,2);
 assert.equal(result.validation.grounding.claims.filter(x=>x.status==='delivered').length,5);
 assert.match(result.text,/研究空白/);
 assert.match(result.text,/候选方向/);
});

test('isolated runtime selects once and binds only displayed keys, metering every provider call',async()=>{
 const query='康复训练的研究进展如何？有哪些值得验证的新方向？';
 const reports=['Function was assessed at follow-up (P < 0.01).','The primary outcome was mobility.'];
 const run=async(wrong,meter)=>runSmartSearch({tenantId:'synthetic-sentence-study',query,networkEnabled:true,
  authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,recordUsage:r=>meter.push(r.usage.totalTokens),
  readPage:async(url,o)=>{
   const i=Number(url.includes('exercise'));
   const paper={source:'MED',id:'234'+i,title:i?'Exercise recovery study':'Walking recovery study',abstractText:'A baseline assessment was conducted. '+reports[i]};
   return o.readRecord(Buffer.from(JSON.stringify({resultList:{result:[paper]}})));
  },
  filterText:(text,sources)=>{
   if(text.includes('主要结局'))assert.deepEqual(sources.map(s=>s.text),[reports[1]]);
   return text;
  },
  providerCall:async(messages,tools)=>{
   const response={usedMock:false,usage:{promptTokens:12,completionTokens:5,totalTokens:17}};
   if(!meter.length)return{...response,content:'',toolCalls:pair};
   assert.equal(tools.length,0);
   const {sources}=JSON.parse(messages.at(-1).content);
   if(meter.length===1){
    assert(sources.every(s=>s.choices.length===2));
    const picks=sources.map(({id})=>({id,key:id+'.S2'}));
    if(wrong==='selection')picks[0].key=picks[1].key;
    return {...response,content:JSON.stringify({picks})};
   }
   assert(!messages.at(-1).content.includes('baseline assessment'));
   assert(sources.every(s=>s.choices.length===1&&!s.title));
   assert.deepEqual(sources.map(s=>s.statisticMarkers),[['检验值'],[]]);
   const facts=sources.map((s,i)=>{
    assert.equal(s.text,undefined);
    assert.deepEqual(s.choices.at(-1),{key:s.id+'.S2',text:i?reports[i]:'Function was assessed at follow-up.'});
    return{id:s.id,text:i?'主要结局是活动能力。':'随访评估了功能。',key:s.choices.at(-1).key};
   });
   const {output}=JSON.parse(messages.at(-1).content);
   assert.deepEqual(Object.keys(output),['W1','W2','limits','gap','proposal']);
   if(!wrong)return {...response,content:JSON.stringify({W1:facts[0].text,W2:facts[1].text,limits:'评估时间不同。',gap:'改善能否维持？',proposal:'通过对照组评估功能变化。'})};
   if(wrong)facts[1].key=facts[0].key;
   return{...response,content:JSON.stringify({facts,limits:{text:'远期影响仍未知。',refs:['W1']},
    gap:{text:'缺少直接比较。',refs:['W1','W2']},proposal:{text:'与常规训练比较随访时活动能力。',refs:['W2']}})};
  }});
 const meter=[];
 const result=await run(false,meter);
 assert.deepEqual(meter,[17,17,17]);
 assert.equal(result.runtimeEvidence.providerCalls,3);
 assert.equal(result.runtimeEvidence.modelInputs.length,3);
 assert.equal(result.tools.length,2);
 assert.equal(result.validation.grounding.claims.filter(c=>c.status==='delivered').length,5);
 assert.deepEqual(result.validation.grounding.claims[3].quotes.map(q=>q.text),reports);
 assertGroundingReceipt(result.validation,result.sources);
 const rejected=[];
 await assert.rejects(run(true,rejected),/SMART_OUTPUT_INVALID/);
 assert.deepEqual(rejected,[17,17,17]);
 const bad=[];
 await assert.rejects(run('selection',bad),/SMART_OUTPUT_INVALID/);
 assert.deepEqual(bad,[17,17]);
});

test('a direct paper read strips inline headings without removing material between comparisons',()=>{
 const abstractText='<h4>Results</h4>Primary P < 0.01, secondary P > 0.05.';
 const body=Buffer.from(JSON.stringify({resultList:{result:[{source:'MED',id:'1234',title:'Synthetic article',abstractText}]}}));
 const r=researchRecord('hub_public_papers',body);
 assert.ok(r.text.includes('Primary P < 0.01, secondary P > 0.05.'));
 assert.doesNotMatch(r.text,/<h4>/);
});

test('long synthesis queries shorten only a terminal study design and retain all clinical terms',()=>{
 const search=keywords=>researchRequest('hub_public_papers',{keywords},{synthesis:true,slot:0});
 const stems=new URL(search('work stress symptoms')).searchParams.get('query');
 assert.match(stems,/TITLE_ABS:stress\* AND TITLE_ABS:symptom\*/);
 const core='chronic shoulder pain adults exercise therapy home monitoring';
 assert.equal(search(core+' systematic review'),search(core+' review'));
 assert.equal(search(core+' randomized controlled trial'),search(core+' randomized'));
 assert.equal(search(core+' women systematic review'),search(core+' women'));
 assert.equal(search('  shoulder pain  exercise   '),search('shoulder pain exercise'));
 assert.match(decodeURIComponent(search('hand pain systematic review')),/systematic/);
 for(const s of [core+' mild symptoms',core+' women adult systematic review',core+' OR systematic review',core+' patient systematic review',core+' account systematic review',core+' \nreview',core+' secret controlled trial'])assert.throws(()=>search(s));
 assert.throws(()=>search('verylongword '.repeat(7)+' systematic review'));
});

test('exclude planned trials by abstract, retain completed studies, null findings and later extension plans',()=>{
 const tool='hub_public_papers',url=researchRequest(tool,{keywords:'activity pain'},{synthesis:true,slot:0});
 const row=(id,abstractText)=>({source:'MED',title:'Activity versus usual care for pain: randomized trial',id,abstractText});
 const planned=row('704','Background Pain is common. Methods The trial will be conducted in a clinic. Participants will be recruited. The primary outcome will be pain. Discussion More work is needed.');
 const select=rows=>researchRecord(tool,Buffer.from(JSON.stringify({resultList:{result:rows}})),url);
 assert.throws(()=>select([planned]),/SMART_NO_RECORD/);
 for(const study of [row('705','Participants were randomized. Pain did not differ between groups. Further studies will be needed.'),
   row('706','Methods Participants will be recruited for a later extension. Results No significant difference in pain was found between groups.'),
   row('707','This prospective study found improvement in activity. Further research will be needed.')]){
  assert.match(select([planned,study]).url,new RegExp(study.id+'$'));
 }
});

test('second search uses full alternative topics for reviews without mixing fragments or widening provider access',()=>{
 const tool='hub_public_papers';
 const request=first=>researchRequest(tool,{keywords:'walking discomfort systematic review'},{synthesis:true,slot:1,primaryKeywords:first});
 const url=request('exercise pain randomized trial'),query=new URL(url).searchParams.get('query');
 assert.match(query,/TITLE_ABS:walking\* AND TITLE_ABS:discomfort\*.* OR .*TITLE_ABS:exercise\* AND TITLE_ABS:pain\*/);
 assert.match(query,/PUB_TYPE:"Review"/);
 assert.throws(()=>request('exercise OR secret'));
 const select=title=>researchRecord(tool,Buffer.from(JSON.stringify({resultList:{result:[
   {source:'MED',id:'708',title,abstractText:'A systematic review with observed outcomes.'}
 ]}})),url);
 assert.match(select('Exercise and pain').url,/708$/);
 assert.match(select('Walking and discomfort').url,/708$/);
 assert.throws(()=>select('Exercise and discomfort'),/SMART_NO_RECORD/);
});
