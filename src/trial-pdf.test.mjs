import test from 'node:test';
import assert from 'node:assert/strict';
import {identify,extractPdfEvidence,summarizeRisk} from './trial-pdf.mjs';
const title='A randomized study of exercise and functional improvement';
const p={id:'W1',pmid:'123',title,doi:'10.1234/exercise-7'};
const header=title+'\nDOI: 10.1234/exercise⁃7';
const body=['1 临床资料\n1.3 纳入标准\n①符合标准；②25~50 岁，愿意参加试验。\n随机数字表分组，密封信封。\n1.4 脱落标准\n符合退出条件则记录为脱落。\n2.1 观察组\n每天完成计划中的训练。\n2.2 对照组\n保持原有的日常活动安排。\n3.1 观察指标\n采用预定评分进行结果测量。\n'+'所有研究人员在基线评估前完成培训。'.repeat(30),
 '3.4 结果\n两组患者均无脱落，随访情况良好。\n'+'两组治疗后评分差异与基线评分比较见表 2。'.repeat(24)+'\n参考文献\n既往研究出现了很多失访病例。'];
test('binding requires unique article title and supported ID if known',()=>{
 assert.equal(identify([header],[p]).paper,p);
 assert.equal(identify([title],[{...p,doi:''}]).basis,'首页题名');
 for(const bad of [title,header+'\nPMID: 98',header+'\nDOI:10.1234/other','References\n'+header,'Study protocol\n'+header,header.replace('7','8')])assert.throws(()=>identify([bad],[p]));
 assert.throws(()=>identify([header],[p,p]));
});
test('ignore structured abstracts, bibliography, list markers and hypothetical losses',()=>{
 const r=extractPdfEvidence([header+'\n摘要\n方法\n纳入标准不应来自摘要。\n结果\n摘要结果不能引用。',...body],[p]);
 assert.match(r.fields[0].quote,/②25~/);
 assert.equal(r.fields[0].location,'PDF 第 2 页');
 assert.match(r.domains[2].quote,/均无脱落/);
 assert.equal(r.domains[2].location,'PDF 第 3 页');
 assert(!JSON.stringify(r).includes('既往研究'));
 assert.throws(()=>extractPdfEvidence([header,'摘要'.repeat(800)],[p]));
});
test('missing reasons and evidence keep evaluation pending; do not average five domains',()=>{
 const domains=Array.from({length:5},(_,key)=>({key}));
 const j=domains.map(()=>({basis:'第 3 页',reason:'核对方案',grade:'低风险'}));
 assert.equal(summarizeRisk(domains,j),'低风险');
 j[0].grade=j[1].grade='有些担忧';
 assert.equal(summarizeRisk(domains,j),'有些担忧');
 assert.equal(summarizeRisk(domains,j,'联合影响大'),'高风险');
 j[0].grade='高风险';assert.equal(summarizeRisk(domains,j),'高风险');
 j[2].reason=' ';assert.equal(summarizeRisk(domains,j),'待核实');
});
test('outcome search does not mix time points and does not infer unrelated outcomes',async()=>{
 const {resultLinks}=await import('./trial-pdf.mjs');
 const c=resultLinks([{quote:'PSQI 14 周'},{quote:'PSQI 4 周'},{quote:'other 4 周'}],{time:'4周',outcome:'PSQI'});
 assert.deepEqual(c.map(r=>r.timeFound),[true,false]);
});
