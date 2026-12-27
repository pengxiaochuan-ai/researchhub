import test from 'node:test';
import assert from 'node:assert/strict';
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
