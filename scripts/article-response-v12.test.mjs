import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseArticleResponse,verifyArticleResponse} from './article-response-policy.mjs';
import {articleReadingProjection} from './article-reading-presentation.mjs';

const archived=JSON.parse(readFileSync(new URL('../docs/testing/evidence/article-free-counterexamples-20261202/real-original-v11.json',import.meta.url)));
function fixture(text){
 const p=archived.message.meta.provenance,pack=structuredClone(p.articleEvidence),raw=structuredClone(p.articleResponseValidation.response);
 pack.source.title='Bibliometric mapping of research methods';
 const id=pack.fragments[0].id;
 pack.fragments[0].text+=' The bibliometric analysis describes institutions and authors.';
 raw.researchType={kind:'interpretation',text:text+'本文仅描述研究机构与作者。',fragmentIds:[id]};
 return {raw:JSON.stringify(raw),pack};
}
test('v12 allows a bibliometric self-reference only when both the current title and cited fragment identify the method',()=>{
 const sentence='本文是一项基于文献计量学的研究，分析研究机构与作者。';
 const {raw,pack}=fixture(sentence);
 const result=parseArticleResponse(raw,pack);
 assert(result.text.includes(sentence));assert.equal(result.validation.schema,'rh-article-response.v12');
 assert.doesNotThrow(()=>verifyArticleResponse(result.validation,pack,result.text));
 const old=parseArticleResponse(raw,pack,{policy:'rh-article-response.v11'});
 assert(!old.text.includes(sentence));assert.doesNotThrow(()=>verifyArticleResponse(old.validation,pack,old.text));
 pack.source.title='Other methods';assert(!parseArticleResponse(raw,pack).text.includes(sentence));
 pack.source.title='Bibliometric mapping';pack.fragments[0].text=archived.message.meta.provenance.articleEvidence.fragments[0].text;assert(!parseArticleResponse(raw,pack).text.includes(sentence));
});
test('bibliometric counts, computed values, and claims about other studies are still withheld',()=>{
 for(const sentence of ['本文是一项文献计量学研究，涉及777名受试者。','本文是一项文献计量学研究，增长98.3%。','原文纳入一项文献计量学研究。']){
  const {raw,pack}=fixture(sentence),result=parseArticleResponse(raw,pack);
  assert(!result.text.includes(sentence));assert(result.validation.sections[0].issues.some(i=>i.code==='NUMBER_UNVERIFIED'));
 }
});
test('authorized v11 reading view names the selected scope without changing the stored response',()=>{
 const msg=archived.message,p=msg.meta.provenance,a=verifyArticleResponse(p.articleResponseValidation,p.articleEvidence,msg.content);
 const r=articleReadingProjection(a,p.articleEvidence);
 assert.match(r.text,/本次选段共/);assert.match(r.text,/核对依据：/);assert(!r.text.includes('依据片段：fragment-'));
 assert.equal(r.sourceTextHash,p.articleResponseValidation.textHash);
});
