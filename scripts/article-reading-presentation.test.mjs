import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyArticleResponse,parseArticleResponse} from './article-response-policy.mjs';
import {renderArticleNumericFact} from './article-numeric-evidence.mjs';
import {articleReadingProjection} from './article-reading-presentation.mjs';

const saved=name=>JSON.parse(readFileSync(new URL('../docs/testing/evidence/article-free-counterexamples-20261202/'+name,import.meta.url)));
const records=['real-original-v11.json','real-protocol-v11.json'].map(saved);
const accepted=d=>{const p=d.message.meta.provenance;return verifyArticleResponse(p.articleResponseValidation,p.articleEvidence,d.message.content);};

test('methods are named before dependent explanations, with source identity and guarded bilingual terminology',()=>{
 const d=records[1],before=JSON.stringify(d),r=articleReadingProjection(accepted(d));assert(r);
 assert(r.text.indexOf('计划采用重复测量线性混合效应模型')<r.text.indexOf('该模型将'));
 assert.match(r.text,/周期排卵率（cycle ovulation rate，COR）/);assert.match(r.text,/经阴道超声（transvaginal ultrasound）/);
 assert.match(r.text,/计划/);assert.match(r.text,/不代表疗效已得到验证/);assert.match(r.text,/来源片段：fragment-2/);
 assert.equal(JSON.stringify(d),before);assert.equal(r.sourceTextHash,d.message.meta.provenance.articleResponseValidation.textHash);
});

test('long verbatim numerical quotes follow the explanation, retain their exact bytes, attribution and references',()=>{
 for(const d of records){const a=accepted(d),r=articleReadingProjection(a);assert(r);assert(r.text.indexOf('## 研究参考价值')<r.text.indexOf('附：原文数值依据'));
  for(const f of a.numericEvidence){const quote=renderArticleNumericFact(f);assert.equal(r.text.split(quote).length,2);assert(r.text.indexOf(quote)>r.text.indexOf('## 研究参考价值'));}
  assert.deepEqual([...r.text.matchAll(/^## (.+)$/gm)].map(m=>m[1]),['结论','依据与来源','局限与下一步','研究参考价值']);
 }
});

test('a repeated model-number warning is explained once without removing partial scope, no-calculation or alignment risks',()=>{
 const p=articleReadingProjection(accepted(records[1]));assert(p);
 assert.equal((p.text.match(/模型数值转述未交付/g)??[]).length,1);assert.match(p.text,/结论、依据与来源/);assert.match(p.text,/未新增计算/);assert.match(p.text,/不表示原文数值已被判定错误/);
 const r=articleReadingProjection(accepted(records[0]));assert(r);assert.match(r.text,/组成／缩写尚未对齐/);assert.match(r.text,/不能据此判定科学矛盾/);assert.match(r.text,/不代表等效/);
 assert.match(r.text,/睡眠效率（原文此处写作 sleep efficacy）/);assert.equal((r.text.match(/### 原文核对要点/g)??[]).length,0);
});

test('unsupported versions and malformed sections fall back rather than rewriting history',()=>{
 const a=accepted(records[1]);assert.equal(articleReadingProjection({...a,validation:{...a.validation,schema:'rh-article-response.v10'}}),null);
 assert.equal(articleReadingProjection({...a,text:a.text.replace('## 依据与来源','## Unexpected')}),null);
});

test('a warning without numerical quote evidence does not promise a nonexistent appendix',()=>{
 const d=records[1],p=d.message.meta.provenance,raw=structuredClone(p.articleResponseValidation.response);
 for(const part of Object.values(raw))part.numericFactIds=[];
 const r=articleReadingProjection(parseArticleResponse(JSON.stringify(raw),p.articleEvidence));assert(r);
 assert(!r.text.includes('完整保留在末尾'));assert(!r.text.includes('附：原文数值依据'));assert.match(r.text,/请核对右侧固定原文/);
});
