import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require=createRequire(import.meta.url);
const esbuild=createRequire(require.resolve('vite/package.json'))('esbuild');
const path=fileURLToPath(new URL('../src/knowledge-reuse/pages/knowledge/EvidenceCertainty.tsx',import.meta.url));
const built=esbuild.buildSync({entryPoints:[path],bundle:true,jsx:'automatic',write:false,format:'cjs',platform:'node',packages:'external'});
const mod={exports:{}};
new Function('require','module',built.outputFiles[0].text)(require,mod);
const {CertaintyForm,appraisalDomains}=mod.exports;
function candidate(docId,outcomeLabel='合成指标'){
 return {docId,outcomeLabel,title:'测试研究'+docId,url:'https://example.invalid/'+docId,stamp:'stamp-'+docId,version:1,
  revision:2,reviewNote:'单篇核对完成',label:'合成摘录',quote:'单篇合成引文',located:5,
  items:appraisalDomains.map(([domain])=>({domain,risk:'low',start:0,end:4,reason:'合成判断理由'}))};
}
const a=candidate('first'),b=candidate('second');
const entry={id:'entry',state:'pending',revision:1,grade:'low',ungradedReasons:[],mine:true,canReview:false,canWithdraw:false,
 population:'合成人群',intervention:'试验处理',comparator:'常规处理',outcome:'合成观察',timepoint:'首次复查',confirmed:true,
 studies:[a,b].map(({docId,stamp,outcomeLabel,revision},i)=>({docId,stamp,outcomeLabel,revision,trialId:'测试试验'+i,basis:'独立试验'+i})),
 domains:['bias','inconsistency','indirectness','imprecision','publication']
  .map((domain,i)=>({domain,judgement:i===3?'very_serious':'none',reason:'合成分级依据'+i}))};
const html=(candidates,record)=>renderToStaticMarkup(React.createElement(CertaintyForm,{id:a.docId,entry:record,candidates,busy:false}));
test('insufficient or missing anchor records cannot be submitted, two outcomes never count as two studies',()=>{
 for(const list of [[],[b],[a],[a,candidate(a.docId,'其他结局')]]){
  const text=html(list);
  assert.match(text,/至少需要两项独立研究|请先完成单篇评价/);
  assert.doesNotMatch(text,/提交分级复核|name="confirmed"|name="judgement-/);
 }
});
test('new grading fixes the anchor, leaves confirmation and five judgements blank and groups reports by document',()=>{
 const text=html([b,a,candidate(a.docId,'其他结局')]);
 assert.equal(text.match(/data-study-index=/g)?.length,2);
 assert.match(text,/name="outcomeLabel-0"/);
 assert.match(text,/当前文献 · 测试研究first/);
 assert.equal(text.match(/name="judgement-\d"/g)?.length,5);
 const check=text.match(/<input [^>]*name="confirmed"[^>]*>/)[0];
 assert.doesNotMatch(check,/checked/);
 assert.doesNotMatch(text,/selected="" value="(?:none|serious|very_serious|unknown)"/);
 assert.match(text,/提交分级复核/);
});
test('pending and approved entries distinguish proposal, individual rationale, calculation and independent actions',()=>{
 const mine=html([a,b],entry);
 assert.match(mine,/拟议证据确定性 · 低/);assert.match(mine,/五方面合计扣减 2 级/);
 for(const part of ['独立试验0','独立试验1','单篇核对完成','单篇合成引文','合成分级依据3'])assert.ok(mine.includes(part));
 assert.doesNotMatch(mine,/value="approve"|value="withdraw"|value="return"|value="submit"/);
 const review=html([a,b],{...entry,mine:false,canReview:true});
 assert.match(review,/value="approve"/);assert.match(review,/value="return"/);
 const done=html([a,b],{...entry,state:'approved',mine:false,canWithdraw:true});
 assert.match(done,/value="withdraw"/);assert.doesNotMatch(done,/拟议证据确定性|value="approve"/);
});
test('ungraded records show each unresolved reason, only the author can resubmit a returned record',()=>{
 const incomplete={...entry,grade:'ungraded',confirmed:false,ungradedReasons:['尚未核实试验独立性','不精确性依据不足']};
 const value=html([a,b],incomplete);
 assert.match(value,/尚未核实试验独立性/);assert.match(value,/不精确性依据不足/);assert.doesNotMatch(value,/合计扣减/);
 const returned={...incomplete,state:'returned',reviewNote:'请补充材料'};
 const edit=html([a,b],returned);
 assert.match(edit,/请补充材料/);assert.match(edit,/提交分级复核/);assert.match(edit,/value="测试试验1"/);
 assert.doesNotMatch(html([a,b],{...returned,mine:false}),/提交分级复核/);
});
