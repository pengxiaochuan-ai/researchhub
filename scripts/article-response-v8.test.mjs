import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';
import{ARTICLE_RESPONSE_POLICY,articleResponseMessages as messages,articleResponseInputProof as proof,parseArticleResponse as parsePolicy,verifyArticleResponse}from'./article-response-policy.mjs';
import{assertArticleExecutionJob}from'../server/research-runtime/article-skill.mjs';
import{articleDeliveryStatus}from'../src/article-delivery.js';
const articleResponseMessages=(s,q,p)=>messages(s,q,p,{policy:'rh-article-response.v8'}),articleResponseInputProof=(m,p,q)=>proof(m,p,q,{policy:'rh-article-response.v8'}),parseArticleResponse=(r,p,o={policy:'rh-article-response.v8'})=>parsePolicy(r,p,o);
const saved=JSON.parse(readFileSync('docs/testing/evidence/opencode-v2-upgrade-20261201/actual-article-task.json')),pack=saved.message.meta.provenance.articleEvidence;
const raw=()=>({...structuredClone(saved.message.meta.provenance.articleResponseValidation.response),limitations:{...saved.message.meta.provenance.articleResponseValidation.response.limitations,sourceComparison:{status:'differences',checkedFragmentIds:['fragment-1','fragment-9'],pairs:[{dimension:'intervention',summary:'摘要与正文对睡眠时长和潜伏期相关方案的表述不同；是否属于同一比较尚待核对。',abstract:{fragmentId:'fragment-1',quote:'Acu alone, Acu + auriculotherapy + point embedding and Acu + western medicine had better effects on prolonging sleep duration and shortening sleep latency.'},body:{fragmentId:'fragment-9',quote:'The results showed that Acu, Acu + AT, and Acu + Med were superior to Med alone in prolonging sleep duration and shortening sleep latency ( P < .05; Fig. 5 ).'}}]}}});
test('v8 requires an actual scoped comparison, binds it into the input proof and execution admission',()=>{
 assert.equal(ARTICLE_RESPONSE_POLICY,'rh-article-response.v11');
 const m=articleResponseMessages('医学文献方法','解读下研究结果',pack),p=articleResponseInputProof(m,pack,'解读下研究结果');
 assert.equal(p.schema,'rh-article-response-input.v8');assert(JSON.parse(m[1].content).responseShape.limitations.sourceComparison);assert.match(m[0].content,/逐字原句/);
 const j=structuredClone(saved.job);j.payload.articleResponsePolicy=ARTICLE_RESPONSE_POLICY;assert.doesNotThrow(()=>assertArticleExecutionJob(j));
 const value=raw();delete value.limitations.sourceComparison;assert.throws(()=>parseArticleResponse(JSON.stringify(value),pack),/SOURCE_COMPARISON/);
});
test('v8 renders the fixed-source difference and projects truthful partial status, while v7 history is byte-identical',()=>{
 const value=raw();const f=pack.fragments.find(f=>f.id==='fragment-9');
 // Choose a complete exact source sentence; offsets are computed by the server.
 const sentence='The results indicated that Acu, Acu + AT, and Acu + Med prolonged sleep duration (Fig. 5 A) and shortened sleep latency (Fig. 5 B) more than Med alone.';
 value.limitations.sourceComparison.pairs[0].body.quote=sentence;
 const r=parseArticleResponse(JSON.stringify(value),pack);assert.match(r.text,/原文描述待核对/);assert.equal(r.validation.delivery.status,'partial');assert.equal(r.validation.sourceComparison.pairs[0].body.quote,sentence);
 assert.doesNotThrow(()=>verifyArticleResponse(r.validation,pack,r.text));
 assert.equal(articleDeliveryStatus({meta:{sourceStatus:'current',provenance:{articleResponseValidation:r.validation}}}),'partial');
 const old=saved.message.meta.provenance.articleResponseValidation;
 const rebuilt=parseArticleResponse(JSON.stringify(old.response),pack,{policy:'rh-article-response.v7'});
 assert.deepEqual(rebuilt.validation,old);assert.equal(rebuilt.text,saved.message.content);
 const forged=structuredClone(r.validation);forged.sourceComparison.pairs[0].body.fieldOffset++;
 assert.throws(()=>verifyArticleResponse(forged,pack,r.text),/ARTICLE_RESPONSE_CHANGED/);
});
