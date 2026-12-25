import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blocksResearchNetwork,researchQuestion} from './research-question.mjs';

const q = '最新的针灸 领域 关于治疗抑郁症有那些方案';
const plan = (text,asOf = '2026-12-21') => researchQuestion(text,{asOf});
const topic = '针灸干预抑郁症';

test('R01/V01 conversational requests yield a stable public query with no raw input', () => {
 const expected=plan(q);
 assert.equal(expected.topic,topic);
 assert.deepEqual(expected.terms,[['acupuncture','electroacupuncture','moxibustion'],['depression','depressive disorder']]);
 assert.deepEqual(expected.indexes,['europepmc']);
 assert.deepEqual(expected.date,{start:'2024-12-21',end:'2026-12-21'});
 assert.equal(expected.asOf,'2026-12-21');
 assert.equal(expected.limit,10);
 assert.deepEqual(expected.designs,[]);
 assert(!JSON.stringify(expected).includes(q));
 for(const text of [q.replaceAll(' ',''),q.replace('那些','哪些'),'帮我看看'+q,q+'，帮我看看？',
  '针灸治疗抑郁症有哪些最新的研究方案？','最新的针灸治疗抑郁症有哪些方案，列出来源。']) {
  assert.deepEqual(plan(text),expected,text);
 }
 assert.equal(plan('针灸治疗抑郁症有哪些方案').date,null);
 assert.deepEqual(plan('针灸治疗抑郁症有哪些方案').terms,expected.terms);
});

test('R05/V03 keeps explicit date windows, clamps leap day and rejects invalid ranges', () => {
 const date = (words,asOf) => plan(words+topic+'有哪些研究',asOf).date;
 assert.deepEqual(date('近两年','2024-02-29'),{start:'2022-02-28',end:'2024-02-29'});
 assert.deepEqual(date('最近1个月','2024-03-31'),{start:'2024-02-29',end:'2024-03-31'});
 assert.deepEqual(date('2024年'),{start:'2024-01-01',end:'2024-12-31'});
 assert.deepEqual(date('2024至2026年'),{start:'2024-01-01',end:'2026-12-21'});
 assert.deepEqual(date('2024-02-29至2025-01-01'),{start:'2024-02-29',end:'2025-01-01'});
 assert.deepEqual(plan(topic+'，检索最近三年还有哪些值得研究的方向？').date,{start:'2023-12-21',end:'2026-12-21'});
 for(const text of ['近0年','近2年近3年','2023-02-29至2025-02-28','2026年至2024年','2027年','2024年后','近3天']){
  assert.ok(plan('检索'+text+topic+'的论文')?.clarification,text);
 }
 assert.ok(plan(q,'2025-02-29')?.clarification);
});

test('V08/V09 handles single-source, combined databases and explicit study designs separately', () => {
 const papers=plan('只查 PubMed 中近两年针灸治疗抑郁症的5篇随机对照试验');
 assert.deepEqual(papers.indexes,['pubmed']);
 assert.deepEqual(papers.designs,['rct']);
 assert.equal(papers.limit,5);
 assert.deepEqual(plan('检索针灸治疗抑郁症的系统综述和随机对照试验').designs,['rct','systematic-review']);
 assert.deepEqual(plan('请检索最新的针灸治疗抑郁症的论文和临床试验注册记录').indexes,['europepmc','trials']);
 assert.deepEqual(plan('查找针灸治疗抑郁症的临床试验登记').indexes,['trials']);
 assert.deepEqual(plan('在ClinicalTrials.gov查找针灸治疗抑郁症的注册记录').indexes,['trials']);
 assert.deepEqual(plan('检索 PubMed 和 Europe PMC 关于针灸治疗抑郁症的论文').indexes,['europepmc','pubmed']);
 assert.deepEqual(plan('请查询 PubMed 中最新的针灸治疗抑郁症的论文').indexes,['pubmed']);
 assert.deepEqual(plan('在PubMed查询电针治疗失眠的论文').terms,[['electroacupuncture','electro-acupuncture'],['insomnia']]);
});

test('V02/V03 no widening of explicit population, intervention, quantity, negation or logic', () => {
 for(const text of ['只纳入成人','排除联合用药','不包括电针','不看随机试验','仅儿童','仅纳入样本量大于50人','仅限中文文献','不要PubMed','只查PubMed和临床登记','列出11篇','全文']){
  const p=plan('检索'+topic+'的论文，'+text);
  assert.ok(p?.clarification,text);
  assert(!p.terms,text);
 }
 assert.ok(plan('检索针灸或电针治疗抑郁症的论文')?.clarification);
 assert.notDeepEqual(plan('检索针灸治疗抑郁症状的论文')?.terms,plan(q).terms);
 assert.notDeepEqual(plan('针灸治疗未知病和抑郁症有哪些方案')?.terms,plan(q).terms);
});

test('V04 does not reinterpret private, patient, study design, topic-free or web-only work', () => {
 for(const text of ['我自己患有抑郁症，该怎么针灸治疗？','帮我设计一个针灸治疗抑郁症的研究方案','我想要个针灸治疗抑郁症的处方','制定针灸治疗抑郁症的研究设计','检索未知病新进展','读取https://example.org/针灸的论文','查找针灸治疗抑郁症指南官网','查询针灸治疗抑郁症的临床指南','检索WHO针灸认证要求','订阅最新针灸研究','每月给我推送针灸治疗抑郁症研究','继续','比较上述文献','翻译针灸治疗抑郁症的论文','最新的','',null]){
  assert.equal(plan(text),null,text);
 }
 assert.equal(blocksResearchNetwork('读取https://example.org/paper'),false);
});

test('V05/V06 never plan new research network access on private details or local-only wording', () => {
 for(const prefix of ['仅限本领域','只用本库','只检索本站','只用Hub','不要联网','不查外部','不要使用智能搜索','只在当前领域查','仅查已审核资料','禁止搜索公开资料','仅限站内','不 联 网','do not browse','原始病历','内部项目代号 ABC123','看我的附件','姓名张某','私有课题','受试者编号 SYN-1','/Users/mac/demo','研究数据','我上传的文件','demo@example.org','１３８００１３８０００']){
  const text=prefix+'，'+q;
  assert.equal(blocksResearchNetwork(text),true,prefix);
  assert.equal(plan(text),null,prefix);
 }
 for(const text of [q,'公开搜索针灸抑郁症文献','针灸研究中如何评价抑郁症患者生活质量？']){
  assert.equal(blocksResearchNetwork(text),false,text);
 }
});

test('A19 complete questions recognize an explicit updated interval without dropping restrictions',()=>{
 const expected=plan('近三年针灸治疗抑郁症有哪些研究');
 for(const text of ['扩大到近三年，继续检索针灸治疗抑郁症的研究','继续检索近三年的针灸治疗抑郁症方案','再查近三年针灸治疗抑郁症的文献']){
  assert.deepEqual(plan(text),expected,text);
 }
 for(const prefix of ['只纳入成人','仅查儿童','排除联合用药','不要再查','近两年','我的病历','仅查本领域']){
  assert.ok(!plan(prefix+'，继续检索近三年的针灸治疗抑郁症方案')?.terms,prefix);
 }
 for(const text of ['再查近三年','扩大到近三年','继续检索近三年'])assert.equal(plan(text),null);
});

test('comparison dimensions after the trial query are not extra eligibility criteria',()=>{
 const q='近一年针灸治疗抑郁症的随机对照试验有哪些？';
 const expected=plan(q);
 for(const task of ['请比较干预方案、对照和结局，并指出证据局限。','对比各研究的干预措施、对照组与主要结局。']){
  assert.deepEqual(plan(q+task),expected);
 }
 for(const tail of ['请比较常规治疗对照和结局','请比较干预方案、对照和结局，排除耳针','只纳入安慰剂对照'])assert(plan(q+tail).clarification);
});
