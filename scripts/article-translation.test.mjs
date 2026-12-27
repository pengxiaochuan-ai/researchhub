import test from 'node:test';
import assert from 'node:assert/strict';
import {articleSelectionOptions} from '../server/hub-sources/article-excerpts.mjs';
import {buildArticleEvidencePack,assertArticlePackMatches} from '../server/hub-sources/article-evidence.mjs';
import {routeSkillTask} from '../server/ai-agent/skill-routing.mjs';
import {articleResponseMessages,articleResponseInputProof,parseArticleResponse,verifyArticleResponse,restoreArticleCoreResult,articleCoreText} from './article-response-policy.mjs';
import {TRANSLATION_POLICY,TRANSLATION_MODE} from './article-translation.mjs';
import {assertArticleExecutionJob,ARTICLE_SKILL_EXECUTION} from '../server/research-runtime/article-skill.mjs';

const data=[['Methods','We measured the distance.'],['Results','There was no significant difference (95% CI −2.1 to 3.3 mm).'],['Results','The score may be lower.']];
const reading={blocks:data.map(([title,text],i)=>({type:'section',title,children:[{type:'p',id:'p'+i,text}]}))};
const item={id:'pmc-PMC99001001',articleVersion:'PMC99001001.1',rawSha256:'a'.repeat(64),reviewVersion:'1',title:'Synthetic experiment',abstract:'Synthetic result.',abstractDisplayVersion:'1',abstractAiReviewVersion:'1',bodyDisplayVersion:'1',bodyAiReviewVersion:'1',tableDisplayVersion:'1',tableAiReviewVersion:'1',body:data.map(x=>x[1]).join(' '),tables:[1,2].map(i=>({id:'t'+i,label:'Table '+i,rows:[['Arm','Value'],['A',String(i)]],footnote:'The threshold was '+i+' mg.'}))};
const make=(q,source=item)=>buildArticleEvidencePack(source,reading,articleSelectionOptions(q));
const q='请逐段翻译结果和表 2 脚注',opts={policy:TRANSLATION_POLICY};
const pack=make(q);
const example=['差异无统计学意义（⟦A⟧置信区间 ⟦B⟧ 至 ⟦C⟧ ⟦D⟧）。','评分可能更低。','阈值为 ⟦E⟧ ⟦F⟧。'];
const encode=rows=>JSON.stringify({translations:rows.map((text,i)=>({id:'s'+(i+1),text}))});
const accept=rows=>parseArticleResponse(encode(rows),pack,opts);
test('translation uses the owner-bound article tool only and never upgrades the scope',()=>{
 const context={kind:'article'};
 const route=routeSkillTask({text:q,context});
 assert.equal(route.mode,TRANSLATION_MODE);assert.deepEqual(route.requiredTools,['hub_article_evidence']);
 assert.notEqual(routeSkillTask({text:q,context:{kind:'hub'}}).mode,route.mode);
 assert.notEqual(routeSkillTask({text:'翻译这几篇论文',context}).mode,route.mode);
 assert.equal(routeSkillTask({text:'精读表 2',context}).mode,'existing-fixed-article');
 const job={text:q,payload:{articleResponsePolicy:opts.policy,articleEvidence:pack,hubSkillRoute:{decision:route},hubArticleExecution:{schema:ARTICLE_SKILL_EXECUTION,instructionHash:'a'.repeat(64)}}};
 assertArticleExecutionJob(job);job.payload.articleResponsePolicy='rh-article-response.v12';
 assert.throws(()=>assertArticleExecutionJob(job),/ROUTE_CHANGED/);
});
test('selected table, headers, exact rows and footnote are sealed without a different table fallback',()=>{
 const p=make('解读方法和结果，核对表2');
 const t=p.fragments.filter(f=>f.field==='table');
 assert.equal(t.length,1);assert.equal(t[0].locator.tableId,'t2');
 assert.equal(t[0].locator.footnote,item.tables[1].footnote);
 assert.equal(t[0].text,JSON.stringify(item.tables[1].rows[1]));
 assert.deepEqual(t[0].locator.columns,[item.tables[1].rows[0]]);
 assert(p.fragments.some(f=>f.role==='methods')&&p.fragments.some(f=>f.role==='results'));
 assertArticlePackMatches(p,item,reading);
 const many=structuredClone(item);
 for(let row=0;row<24;row++)many.tables[1].rows.push(['Other',String(row)]);
 const blocks=structuredClone(reading.blocks);
 for(let n=0;n<14;n++){
  const text='Secondary result '+n+'.';
  blocks.push({type:'section',title:'Results',children:[{type:'p',id:'r'+n,text}]});
  many.body+=' '+text;
 }
 const bounded=buildArticleEvidencePack(many,{blocks},articleSelectionOptions('解读方法和结果，核对表2'));
 assert.equal(bounded.fragments.length,10);
 assert(bounded.fragments.some(f=>f.role==='methods'));
 assert(bounded.fragments.some(f=>f.role==='results'));
 assert.equal(bounded.fragments.filter(f=>f.field==='table').length,2);
 assert(bounded.fragments.filter(f=>f.field==='table').every(f=>f.locator.tableId==='t2'));
 assertArticlePackMatches(bounded,many,{blocks});
 const drift=structuredClone(item);drift.tables[1].footnote='Another footnote.';
 assert.throws(()=>assertArticlePackMatches(pack,drift,reading),/EVIDENCE_CHANGED/);
 assert.throws(()=>make('精读表3'),{code:'ARTICLE_EXCERPT_UNAVAILABLE'});
 assert.throws(()=>make(q,{...item,tableAiReviewVersion:null}),{status:422});
});
test('paragraph mapping excludes other paragraphs and refuses missing, ambiguous or excessive requests',()=>{
 assert.deepEqual(make('翻译结果第2段').fragments.map(x=>x.text),[data[2][1]]);
 for(const s of ['翻译结果第3段','翻译表格脚注','翻译表1和表2脚注','翻译全文','翻译正文'])assert.throws(()=>make(s),{status:422});
 const escaped=structuredClone(item);escaped.tables[1].footnote='A "quoted" term.';
 assert.throws(()=>make('翻译表2脚注',escaped),{status:422});
 assert.throws(()=>make('翻译摘要',{...item,abstract:'a'.repeat(1201)}),{status:422});
});
test('translation model receives only masked excerpts and no raw quantity or previous answer',()=>{
 const messages=articleResponseMessages('system',q,pack,opts);
 const proof=articleResponseInputProof(messages,pack,q,opts);
 assert.equal(proof.fragments.length,3);assert.equal(proof.packHash,pack.packHash);
 const {segments}=JSON.parse(messages[1].content);
 assert.equal(segments[0].text,'There was no significant difference (⟦A⟧ CI ⟦B⟧ to ⟦C⟧ ⟦D⟧).');
 assert.equal(segments[2].text,'The threshold was ⟦E⟧ ⟦F⟧.');
 messages[1].content+='x';assert.throws(()=>articleResponseInputProof(messages,pack,q,opts));
});
test('verified bilingual pairs restore sealed signs, units and footnotes on reload, no recalculation',()=>{
 const a=accept(example);
 assert(a.text.includes('差异无统计学意义'));assert(a.text.includes('−2\\.1 至 3\\.3 mm'));assert(a.text.includes('阈值为 2 mg'));
 assert.equal(a.validation.anchors.length,3);assert.equal(a.validation.sections.length,3);
 assert.equal(restoreArticleCoreResult({finalText:articleCoreText(a)},a,pack).finalText,a.text);
 assert.throws(()=>verifyArticleResponse(a.validation,pack,a.text+'x'));
 assert.throws(()=>restoreArticleCoreResult({finalText:'not verified'},a,pack));
 const changed=structuredClone(a.validation);changed.anchors[0].fragmentId='another';
 assert.throws(()=>verifyArticleResponse(changed,pack,a.text));
});
test('rejects missing, reordered, added or invented values, negation loss, polarity flip, omitted limitation and links',()=>{
 for(const row of [example.slice(1),example.toReversed(),...[
 [0,'无统计学意义','显著'],[0,'无统计学意义','无统计学意义，两组等效'],[0,'置信区间','范围'],[0,'⟦A⟧','⟦B⟧'],[1,'更低','更高'],[1,'可能','肯定'],[1,'可能','可能9'],[2,'⟦F⟧','kg'],[2,'⟦F⟧','kg ⟦F⟧'],[2,'⟦E⟧','⟦E⟧千克'],[2,'⟦E⟧','<⟦E⟧'],[2,'阈值','https://example.com']].map(([i,a,b])=>example.with(i,example[i].replace(a,b)))])assert.throws(()=>accept(row),/ARTICLE_TRANSLATION_UNVERIFIED/);
});

test('case report sections keep their specific roles and selected scale rows retain a stable table number',()=>{
 const blocks=['Clinical assessment','Intervention protocol','Clinical course and outcomes','Summary of outcomes'].map((title,i)=>({type:'section',title,children:[{type:'p',id:'case'+i,text:'Observation '+i+'.'}]}));
 const copy={...item,body:blocks.map(b=>b.children[0].text).join(' '),tables:[{label:'Table 2',rows:[['Measure','Week 2'],['First','1'],['Second','2'],['ISI score','3'],['HAMD-17 score','4']]}]};
 const question='精读方法和结果并核对表2的 ISI 与 HAMD-17';
 const p=buildArticleEvidencePack(copy,{blocks},articleSelectionOptions(question));
 assert(p.fragments.some(f=>f.role==='methods')&&p.fragments.some(f=>f.role==='results'));
 const rows=p.fragments.filter(f=>f.field==='table');
 assert.deepEqual(rows.map(f=>f.locator.rowIndex),[3,4]);assert.equal(rows[0].locator.label,'Table 2');
 const old=buildArticleEvidencePack(copy,{blocks},{question,policyVersion:'rh-article-evidence-v5'});
 assert.deepEqual(old.fragments.filter(f=>f.field==='table').map(f=>f.locator.rowIndex),[1,2]);
 assertArticlePackMatches(old,copy,{blocks});assertArticlePackMatches(p,copy,{blocks});
});

test('English possessives are not seconds; new and historical receipts stay distinct',()=>{
 const question='翻译方法第1段';
 const original="Rubin’s rules and Fisher's test were used after 20 s and 5s.";
 const sample=buildArticleEvidencePack({...item,body:original},{blocks:[{type:'section',title:'Methods',children:[{type:'p',id:'p1',text:original}]}]},articleSelectionOptions(question));
 const legacy={policy:'rh-article-response.v13'};
 const now=encode(['鲁宾规则和费舍尔检验在 ⟦A⟧ ⟦B⟧ 和 ⟦C⟧⟦D⟧ 后使用。']);
 const old=encode(['鲁宾⟦A⟧规则和费舍尔⟦B⟧检验在 ⟦C⟧ ⟦D⟧ 和 ⟦E⟧⟦F⟧ 后使用。']);
 const current=parseArticleResponse(now,sample,opts);
 const history=parseArticleResponse(old,sample,legacy);
 parseArticleResponse(now.replace('鲁宾规则','Rubin’s 规则'),sample,opts);
 assert.throws(()=>parseArticleResponse(now.replace('鲁宾规则','鲁宾 s 规则'),sample,opts));
 assert.match(current.text,/鲁宾规则和费舍尔检验在 20 s 和 5s/);
 assert.match(history.text,/鲁宾s规则和费舍尔s检验在 20 s 和 5s/);
 for(const v of [current,history])verifyArticleResponse(v.validation,sample,v.text);
 assert.throws(()=>parseArticleResponse(old,sample,opts));
 assert.throws(()=>parseArticleResponse(now,sample,legacy));
 assert.throws(()=>parseArticleResponse(now.replace('⟦B⟧',''),sample,opts));
 assert.throws(()=>verifyArticleResponse(history.validation,sample,current.text));
});
