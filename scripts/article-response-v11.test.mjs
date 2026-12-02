import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ARTICLE_RESPONSE_POLICY,parseArticleResponse,verifyArticleResponse,articleResponseMessages,articleResponseInputProof} from './article-response-policy.mjs';

const records=['real-original-v10-not-accepted.json','real-protocol-v10-partial.json'].map(name=>JSON.parse(readFileSync(new URL('../docs/testing/evidence/article-source-differences-20261202/'+name,import.meta.url))));
const saved=d=>({pack:d.message.meta.provenance.articleEvidence,validation:d.message.meta.provenance.articleResponseValidation,text:d.message.content});

test('sealed v10 remains byte-exact while the same raw is a separate new-policy counterexample',()=>{
 for(const d of records){const {pack,validation,text}=saved(d);assert.equal(parseArticleResponse(JSON.stringify(validation.response),pack,{policy:'rh-article-response.v10'}).text,text);assert.doesNotThrow(()=>verifyArticleResponse(validation,pack,text));}
});

test('a model no-difference claim cannot suppress source-backed unresolved composition and negative finding',()=>{
 const {pack,validation}=saved(records[0]);
 const r=parseArticleResponse(JSON.stringify(validation.response),pack);
 assert.match(r.text,/组成／缩写尚未对齐/);
 assert.match(r.text,/sleep efficacy/);
 assert.match(r.text,/未见显著差异/);
 assert.match(r.text,/不代表等效/);
 assert.equal(r.validation.delivery.status,'partial');
 assert(r.validation.sourceReview.items.some(x=>x.kind==='composition-alignment'&&x.sources.some(s=>s.fragmentId==='fragment-1')&&x.sources.some(s=>s.fragmentId==='fragment-9')));
 assert(r.validation.sourceReview.items.some(x=>x.kind==='negative-finding'&&x.sources[0].fragmentId==='fragment-10'));
 assert.doesNotThrow(()=>verifyArticleResponse(r.validation,pack,r.text));
});

test('timepoint-containing prose remains withheld while source-bound qualitative methods are independently displayed',()=>{
 const {pack,validation}=saved(records[1]);const r=parseArticleResponse(JSON.stringify(validation.response),pack);
 assert.match(r.text,/原文方法要点/);assert.match(r.text,/主要结局/);assert.match(r.text,/cycle ovulation rate/);assert.match(r.text,/transvaginal ultrasound/);
 assert.match(r.text,/计划采用重复测量线性混合效应模型/);
 assert.match(r.text,/组别、时间点及其交互作用为固定效应/);assert.match(r.text,/研究中心和受试者为随机效应/);
 assert(!r.citationText.includes('第12周'));assert(!r.citationText.includes('第24周'));
 assert.match(r.text,/时点与完整定义请核对原文/);assert.equal(r.validation.delivery.status,'partial');
 assert(r.validation.sourceReview.items.some(x=>x.kind==='planned-primary-outcome'));
 assert(r.validation.sourceReview.items.some(x=>x.kind==='planned-mixed-model'));
 const tampered=structuredClone(r.validation);tampered.sourceReview.items[0].sources[0].quote+=' invented';assert.throws(()=>verifyArticleResponse(tampered,pack,r.text),/ARTICLE_RESPONSE_CHANGED/);
});

test('new obligations are part of the model input proof and cannot be changed or borrowed from another pack',()=>{
 assert.equal(ARTICLE_RESPONSE_POLICY,'rh-article-response.v11');
 const {pack}=saved(records[1]),question='解释本篇方法';const messages=articleResponseMessages('研究',question,pack),body=JSON.parse(messages[1].content);
 assert(body.sourceReview.items.some(x=>x.kind==='planned-mixed-model'));
 assert.equal(articleResponseInputProof(messages,pack,question).schema,'rh-article-response-input.v11');
 body.sourceReview.items[0].sources[0].quote+=' invented';const forged=structuredClone(messages);forged[1].content=JSON.stringify(body);assert.throws(()=>articleResponseInputProof(forged,pack,question),/ARTICLE_MODEL_INPUT_CHANGED/);
});
