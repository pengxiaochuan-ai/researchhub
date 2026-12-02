import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';
import{ARTICLE_RESPONSE_POLICY,parseArticleResponse,verifyArticleResponse,articleResponseMessages,articleResponseInputProof}from'./article-response-policy.mjs';
import{classifyArticleNumbers}from'./article-response-numbers.mjs';
const old=JSON.parse(readFileSync('docs/testing/evidence/article-source-differences-20261202/real-protocol-v9-partial.json')),p=old.message.meta.provenance,pack=p.articleEvidence;
test('v10 keeps an indefinite protocol design while quantities remain withheld and v9 history remains exact',()=>{
 assert.equal(ARTICLE_RESPONSE_POLICY,'rh-article-response.v11');
 const historical=parseArticleResponse(JSON.stringify(p.articleResponseValidation.response),pack,{policy:'rh-article-response.v9'});assert.deepEqual(historical.validation,p.articleResponseValidation);assert.equal(historical.text,old.message.content);
 const r=parseArticleResponse(JSON.stringify(p.articleResponseValidation.response),pack,{policy:'rh-article-response.v10'});assert.match(r.text,/这是一项前瞻性、多中心、随机、假针对照试验方案/);assert(!r.citationText.includes('第12周'));assert(!r.citationText.includes('未提供效应量假设或把握度计算细节'));
 assert.doesNotThrow(()=>verifyArticleResponse(r.validation,pack,r.text));assert.match(articleResponseMessages('方法','解释研究方案',pack,{policy:'rh-article-response.v10'})[0].content,/服务器恢复完整原句/);
 const messages=articleResponseMessages('方法','解释研究方案',pack,{policy:'rh-article-response.v10'});assert.equal(articleResponseInputProof(messages,pack,'解释研究方案',{policy:'rh-article-response.v10'}).schema,'rh-article-response-input.v10');
 const changed=structuredClone(messages);changed[0].content=changed[0].content.replace('服务器恢复完整原句','省略来源限定');assert.throws(()=>articleResponseInputProof(changed,pack,'解释研究方案',{policy:'rh-article-response.v10'}),/ARTICLE_MODEL_INPUT_CHANGED/);
 for(const text of ['纳入一项前瞻性研究。','这是一项纳入30人的试验。','评分下降一半。','纳入一百种疗法。','仅一篇为英文。'])assert.equal(classifyArticleNumbers(text,{fragments:[]},{policy:'qualitative-v5'}).unverified,true);
});
