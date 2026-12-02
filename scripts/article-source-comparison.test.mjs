import test from 'node:test';
import assert from 'node:assert/strict';
import {verifySourceComparison} from './article-source-comparison.mjs';
const pack={fragments:[
 {id:'fragment-a',field:'abstract',text:'Treatment A plus B improved sleep. The comparator was not specified.',offset:20,locator:{kind:'abstract'}},
 {id:'fragment-b',field:'body',text:'Treatment A was compared with C for sleep. Long-term effects were uncertain.',offset:100,locator:{anchor:'results',section:'Results'}}
]};
const valid=()=>({status:'differences',checkedFragmentIds:['fragment-a','fragment-b'],pairs:[{dimension:'intervention',summary:'摘要与正文列出的干预组成不同，比较条件是否相同仍待核对。',abstract:{fragmentId:'fragment-a',quote:'Treatment A plus B improved sleep.'},body:{fragmentId:'fragment-b',quote:'Treatment A was compared with C for sleep.'}}]});
test('difference receipt binds exact dual source spans and renders a scoped warning, not an independently verified conflict',()=>{
 const r=verifySourceComparison(valid(),pack);
 assert.match(r.text,/原文描述待核对/);assert.match(r.text,/AI提示/);assert.match(r.text,/fragment-a.*fragment-b/);
 assert.equal(r.receipt.pairs[0].abstract.fieldOffset,20);assert.equal(r.receipt.pairs[0].body.fieldOffset,100);
 assert.match(r.receipt.pairs[0].body.textHash,/^[a-f0-9]{64}$/);assert.deepEqual(r.receipt.pairs[0].body.locator,pack.fragments[1].locator);
 assert.equal(r.receipt.semanticVerification,'researcher-review-required');assert.equal(r.partial,true);
});
test('missing check, invalid source roles, invented or ambiguous quotations and stale fragments reject delivery',()=>{
 assert.throws(()=>verifySourceComparison(undefined,pack),/SOURCE_COMPARISON/);
 for(const change of [v=>v.pairs[0].body.fragmentId='another-paper',v=>v.pairs[0].abstract.fragmentId='fragment-b',v=>v.pairs[0].body.quote='Treatment B was superior.',v=>v.checkedFragmentIds=['fragment-a']]){
  const v=valid();change(v);assert.throws(()=>verifySourceComparison(v,pack),/SOURCE_COMPARISON/);
 }
 const repeated=structuredClone(pack);repeated.fragments[0].text+=' Treatment A plus B improved sleep.';
 assert.throws(()=>verifySourceComparison(valid(),repeated),/SOURCE_COMPARISON/);
});
test('comparison explanations cannot invent values, external citations or decide which source is right',()=>{
 for(const summary of ['疗效提高50%。','摘要错误，正文正确。','全文一致。','请看 https://example.test','请看[99]','fragment-a显示确定疗效。']){
  const v=valid();v.pairs[0].summary=summary;assert.throws(()=>verifySourceComparison(v,pack),/SOURCE_COMPARISON/);
 }
});
test('a no-difference result requires actual abstract and body coverage and is scoped to selected material',()=>{
 const v={status:'not_identified',checkedFragmentIds:['fragment-a','fragment-b'],pairs:[]};const r=verifySourceComparison(v,pack);
 assert.match(r.text,/本次选段未检出/);assert.match(r.text,/不代表全文一致/);assert.equal(r.partial,false);
 assert.throws(()=>verifySourceComparison({...v,checkedFragmentIds:['fragment-a']},pack),/SOURCE_COMPARISON/);
 assert.throws(()=>verifySourceComparison({...v,pairs:valid().pairs},pack),/SOURCE_COMPARISON/);
});
test('insufficient matching evidence is explicit and never converted into an agreement claim',()=>{
 const r=verifySourceComparison({status:'insufficient',checkedFragmentIds:['fragment-a'],pairs:[]},pack);
 assert.match(r.text,/不足以/);assert.equal(r.partial,true);
});
test('unique phrases cannot masquerade as complete source sentences or detach negation and conditions',()=>{
 for(const [side,quote] of [['abstract','plus B'],['body','with C'],['abstract','Treatment A plus B improved sleep']]){
  const v=valid();v.pairs[0][side].quote=quote;assert.throws(()=>verifySourceComparison(v,pack),/SOURCE_COMPARISON/);
 }
 const p=structuredClone(pack);p.fragments[0].text='Treatment A plus B improved sleep; however, this was not statistically significant.';
 const v=valid();v.pairs[0].abstract.quote='Treatment A plus B improved sleep';assert.throws(()=>verifySourceComparison(v,p),/SOURCE_COMPARISON/);
 v.pairs[0].abstract.quote=p.fragments[0].text;assert.doesNotThrow(()=>verifySourceComparison(v,p));
 p.fragments[0].text='Treatment A plus B improved sleep; however';v.pairs[0].abstract.quote=p.fragments[0].text;
 assert.throws(()=>verifySourceComparison(v,p),/SOURCE_COMPARISON/);
});
test('the new qualitative summary cannot inherit legacy allowances for sourced years or study counts',()=>{
 const p=structuredClone(pack);p.fragments[0].text+=' A 2020 cohort study reported a benefit.';
 const v=valid();v.pairs[0].summary='2020年队列研究的摘要与正文列出的干预组成不同，比较条件仍待核对。';
 assert.throws(()=>verifySourceComparison(v,p),/SOURCE_COMPARISON/);
});
test('aligned comparisons require a shared outcome in the same single complete sentence on both sides',()=>{
 const v=valid();v.pairs[0].outcome='for sleep';
 assert.throws(()=>verifySourceComparison(v,pack,{aligned:true}),/SOURCE_COMPARISON/);
 const p=structuredClone(pack);p.fragments[0].text='Treatment A plus B improved sleep duration.';p.fragments[1].text='Treatment A improved sleep duration compared with C.';
 v.pairs[0].outcome='sleep duration';v.pairs[0].abstract.quote=p.fragments[0].text;v.pairs[0].body.quote=p.fragments[1].text;
 assert.doesNotThrow(()=>verifySourceComparison(v,p,{aligned:true}));
 v.pairs[0].body.quote+=' Another result was reported.';p.fragments[1].text=v.pairs[0].body.quote;
 assert.throws(()=>verifySourceComparison(v,p,{aligned:true}),/SOURCE_COMPARISON/);
});
test('an aligned comparison cannot borrow a Latin intervention composition from elsewhere in the fragment',()=>{
 const p=structuredClone(pack);p.fragments[0].text='Acu + AT improved sleep duration.';p.fragments[1].text='Acu + Med improved sleep duration.';
 const v=valid();v.pairs[0]={...v.pairs[0],outcome:'sleep duration',abstract:{fragmentId:'fragment-a',quote:p.fragments[0].text},body:{fragmentId:'fragment-b',quote:p.fragments[1].text},summary:'Acu + AT + Med与摘要的方案不同，仍需核对。'};
 p.fragments[1].text+=' Another intervention was Acu + AT + Med.';
 assert.throws(()=>verifySourceComparison(v,p,{aligned:true}),/SOURCE_COMPARISON/);
 p.fragments[0].text='Acu + point stimulation improved sleep duration.';p.fragments[1].text='Acu + AT improved sleep duration.';
 v.pairs[0].abstract.quote=p.fragments[0].text;v.pairs[0].body.quote=p.fragments[1].text;
 v.pairs[0].summary='摘要中的Acu + point embedding与正文中的Acu + AT成分表述不同，比较条件仍待核对。';
 assert.throws(()=>verifySourceComparison(v,p,{aligned:true}),/SOURCE_COMPARISON/);
});
test('server expands unique literal anchors to complete sentences without losing a qualification',()=>{
 const p=structuredClone(pack);p.fragments[0].text='Treatment A plus B improved sleep duration; however, the comparison was uncertain.';p.fragments[1].text='Treatment A improved sleep duration compared with C.';
 const v=valid();v.pairs[0]={...v.pairs[0],outcome:'sleep duration',abstract:{fragmentId:'fragment-a',quote:'A plus B improved sleep duration'},body:{fragmentId:'fragment-b',quote:'Treatment A improved sleep duration'}};
 const r=verifySourceComparison(v,p,{aligned:true,expand:true});assert.equal(r.receipt.pairs[0].abstract.quote,p.fragments[0].text);assert.match(r.receipt.pairs[0].abstract.quote,/however/);assert.equal(r.receipt.pairs[0].abstract.fieldOffset,20);
 const repeated=structuredClone(p);repeated.fragments[0].text+=' Treatment A plus B improved sleep duration.';assert.throws(()=>verifySourceComparison(v,repeated,{aligned:true,expand:true}),/SOURCE_COMPARISON/);
 p.fragments[0].text='Treatment A plus B improved sleep duration; however';assert.throws(()=>verifySourceComparison(v,p,{aligned:true,expand:true}),/SOURCE_COMPARISON/);
});
