import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {renderArticleNumericFact} from './article-numeric-evidence.mjs';
import {articleReadingProjection} from './article-reading-presentation.mjs';
import {
 articleResponseMessages,articleResponseInputProof,parseArticleResponse,verifyArticleResponse
} from './article-response-policy.mjs';

// Synthetic example independent of the production account, question and article.
const question='精读方法和表格，说明设计和血压变化方向。';
const pack={
 policyVersion:'rh-article-evidence-v6',packHash:'a'.repeat(64),
 source:{title:'Blood pressure observations: a case report'},
 fragments:[
  {id:'a',field:'abstract',complete:true,text:'This case report describes a patient with high blood pressure.'},
  {id:'b',field:'body',complete:true,text:'The patient recorded blood pressure at home. There was no control group.'},
  {id:'c',field:'table',complete:true,text:'["SBP","130","122"]',locator:{kind:'table',columns:[['Measure','Baseline','Follow-up']]}}
 ]
};
const interpret=text=>parseArticleResponse(JSON.stringify({
 researchType:{text,fragmentIds:['a','b']},
 observations:{text:'记录的收缩压较基线降低。',fragmentIds:['b','c']},
 limitations:{text:'病例没有对照组。',fragmentIds:['b'],sourceComparison:{status:'not_identified',checkedFragmentIds:['a','b'],pairs:[]}},
 relevance:{text:'可进一步核对测量条件。',fragmentIds:['b']}
}),pack);
test('v12 table reading separates study design from participant counts in the verified prompt',()=>{
 const messages=articleResponseMessages('仅作阅读',question,pack);
 const prompt=messages[0].content;
 assert.match(prompt,/researchType.*首句只写研究设计/u);
 assert.match(prompt,/本文为病例报告。患者/u);
 for(const other of [{...pack,source:{title:'A clinical trial'}},{...pack,fragments:[pack.fragments[2]]}]){
  const revised=articleResponseMessages('仅作阅读',question,other);
  assert.doesNotMatch(revised[0].content,/本文为病例报告。患者/u);
 }
 assert.match(prompt,/一名.*一例.*一项/u);
 assert.match(prompt,/数值.*numericFactIds/u);
 assert.doesNotThrow(()=>articleResponseInputProof(messages,pack,question));
 const altered=structuredClone(messages);
 altered[0].content=prompt.replace('首句只写研究设计','直接写样本量');
 assert.throws(()=>articleResponseInputProof(altered,pack,question),/ARTICLE_MODEL_INPUT_CHANGED/);
 for(const [version,policy] of [['v4','v12'],['v6','v11']]){
  const other=articleResponseMessages('仅作阅读',question,{...pack,policyVersion:'rh-article-evidence-'+version},{policy:'rh-article-response.'+policy});
  assert.doesNotMatch(other[0].content,/首句只写研究设计/u);
 }
});
test('unverified Arabic and Chinese counts stay withheld and split claims remain partial',()=>{
 for(const count of ['一名','一例','两名','5名']){
  const result=interpret('本文为病例报告，观察对象是'+count+'高血压患者。');
  assert.equal(result.validation.sections[0].action,'withheld');
  assert.equal(result.validation.sections[0].issues[0].code,'NUMBER_UNVERIFIED');
  assert.equal(result.validation.delivery.status,'partial');
  assert.doesNotThrow(()=>verifyArticleResponse(result.validation,pack,result.text));
 }
 const split=interpret('本文为病例报告。研究纳入一名高血压患者。');
 assert.equal(split.validation.sections[0].action,'annotated');
 assert.equal(split.validation.delivery.status,'partial');
 assert.match(split.text,/本文为病例报告。/);
 assert.doesNotMatch(split.text,/一名高血压患者/);
});
test('only a sourced qualitative response can complete this example',()=>{
 const result=interpret('本文为病例报告。患者在家记录血压。');
 assert.deepEqual(result.validation.sections.map(x=>x.action),Array(4).fill('continue'));
 assert.equal(result.validation.delivery.status,'complete');
 assert.doesNotThrow(()=>verifyArticleResponse(result.validation,pack,result.text));
 const changed=result.text.replace('患者在家记录血压','患者在家记录血压两次');
 assert.throws(()=>verifyArticleResponse(result.validation,pack,changed),/ARTICLE_RESPONSE_CHANGED/);
});


function pairFixture(change=()=>{}){
 const source=structuredClone(pack),row=source.fragments[2];
 Object.assign(row.locator,{label:'Clinical observations',rowsTotal:2,rowIndex:1});
 source.fragments.push({...row,id:'d',text:'["DBP","80","80"]',locator:{...row.locator,rowIndex:2}});
 source.fragments[1].text+=' Follow-up was short. Treatment effects cannot be inferred.';
 change(source.fragments[3]);
 const messages=articleResponseMessages('仅作阅读',question,source);
 const {numericFacts}=JSON.parse(messages[1].content);
 const response=structuredClone(interpret('本文为病例报告。').validation.response);
 response.observations={text:'收缩压降低。舒张压保持稳定。',fragmentIds:['c','d'],numericFactIds:numericFacts.map(f=>f.id)};
 response.limitations.text='病例没有对照组。随访较短，长期变化仍待核实。';
 return{source,response,messages,parse:()=>parseArticleResponse(JSON.stringify(response),source)};
}

test('v6 table reading prompts with bounded qualitative limitations and preserves both explicitly cited, aligned rows',()=>{
 const {source,messages,parse}=pairFixture();
 const prompt=messages[0].content;
 assert.match(prompt,/limitations.*句号.*分号/u);
 assert.match(prompt,/随访.*定性/u);
 assert.match(prompt,/observations.*同表.*两/u);
 assert.doesNotMatch(prompt,/numericFactIds（每段最多1个）/u);
 const out=parse();
 assert.equal(out.validation.delivery.status,'complete');
 assert.deepEqual(out.numericEvidence.map(f=>f.fragmentId),['c','d']);
 assert.deepEqual(out.validation.sections[1].issues,[]);
 assert.doesNotMatch(out.citationText,/130|122|80/);
 assert.equal(out.validation.tableQuotePolicy,'rh-aligned-table-quotes.v1');
 const reading=articleReadingProjection(out,source);
 for(const f of out.numericEvidence)assert.equal(reading.text.split(renderArticleNumericFact(f)).length,2);
 assert.doesNotThrow(()=>verifyArticleResponse(out.validation,source,out.text));
 assert.throws(()=>verifyArticleResponse(out.validation,source,out.text.replace('80','81')),/ARTICLE_RESPONSE_CHANGED/);
});
test('a second quotation cannot borrow an uncited or incomplete row, a different table, mismatched columns or malformed cells',()=>{
 for(const edit of [
   f=>{f.locator.label='Different table'},f=>{f.locator.columns=[['Measure','After','Before']]},
   f=>{f.locator.rowIndex=1},f=>{f.text='["DBP","80"]'},f=>{f.text='80'}
 ]){
  const {parse}=pairFixture(edit);
  const result=parse();assert.equal(result.numericEvidence.length,1);
 }
 assert.throws(()=>pairFixture(f=>{f.complete=false}),/ARTICLE_AI_EVIDENCE_INCOMPLETE/);
 const {response,parse}=pairFixture();
 response.observations.fragmentIds=['c'];
 const mismatch=parse();assert.equal(mismatch.numericEvidence.length,1);
 assert.equal(mismatch.validation.delivery.status,'partial');
 assert(mismatch.validation.sections[1].issues.some(i=>i.code==='NUMERIC_REFERENCE_UNVERIFIED'));
});
test('unverified duration is still withheld, method limits in separate sentences survive, and legacy one-row receipts replay unchanged',()=>{
 const {source,response,parse}=pairFixture();
 response.limitations.text='病例没有对照组。随访仅七周，长期疗效未知。';
 const result=parse();assert.equal(result.validation.delivery.status,'partial');
 assert.equal(result.validation.sections[2].action,'annotated');
 assert.deepEqual(result.validation.sections[2].issues,[{code:'NUMBER_UNVERIFIED'}]);
 assert.match(result.text,/病例没有对照组/);assert.doesNotMatch(result.text,/七周/);
 const legacy=structuredClone(result.validation);delete legacy.tableQuotePolicy;
 legacy.sections[1].issues.push({code:'NUMERIC_REFERENCE_LIMITED'});
 const text=result.text.replace('\n\n'+renderArticleNumericFact(result.numericEvidence[1]),'');
 legacy.textHash=createHash('sha256').update(text).digest('hex');
 const replay=verifyArticleResponse(legacy,source,text);
 assert.equal(replay.numericEvidence.length,1);assert.equal(replay.validation.delivery.status,'partial');
 assert.throws(()=>verifyArticleResponse({...result.validation,tableQuotePolicy:'other'},source,result.text),/ARTICLE_RESPONSE_CHANGED/);
});

test('the global limit remains two, and a result pair does not grant extra slots to other sections',()=>{
 const {source,response,parse}=pairFixture();
 const extra={id:'e',field:'body',complete:true,text:'At week 3 the patient continued monitoring.'};
 source.fragments.push(extra);
 const {numericFacts}=JSON.parse(articleResponseMessages('仅作阅读',question,source)[1].content);
 response.relevance.fragmentIds=[extra.id];
 response.relevance.numericFactIds=[numericFacts.find(f=>f.fragmentId===extra.id).id];
 const result=parse();
 assert.deepEqual(result.numericEvidence.map(f=>f.fragmentId),['c','d']);
 assert.deepEqual(result.validation.sections[3].issues,[{code:'NUMERIC_REFERENCE_LIMITED'}]);
 response.relevance.fragmentIds=response.observations.fragmentIds;
 response.relevance.numericFactIds=response.observations.numericFactIds;
 delete response.observations.numericFactIds;
 assert.deepEqual(parse().numericEvidence.map(f=>f.fragmentId),['c']);
});
