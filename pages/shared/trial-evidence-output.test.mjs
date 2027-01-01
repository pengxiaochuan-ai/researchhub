import assert from 'node:assert/strict';
import test from 'node:test';
import {evidenceOutput} from './trial-evidence-output.mjs';

const target={design:'个体随机平行组',effect:'按随机分配',comparison:'训练组与对照组',outcome:'辨识准确率',time:'训练结束',result:'见表 3'};
const row={title:'合成试验',pmid:'123',doi:'10.1234/demo',target,overall:'有些担忧',combined:'',
 fields:['population','intervention','comparator','outcomes','limitations'].map((key,i)=>({
  key,note:['初学者','图形训练','常规练习','辨识准确率','仅限单中心'][i],location:'第 2 页',quote:'私有原句'})),
 domains:['randomization','deviations','missing','measurement','reporting'].map((key,i)=>({
  key,location:'第 4 页',quote:'敏感段落',review:{grade:i?'低风险':'有些担忧',basis:'第 5 页',reason:i?'已查计划':'序列信息不足'}}))};
const later={...row,target:{...target,time:'复测',outcome:'辨识速度',result:'见附表'}};

test('each result is cited and keeps its own target, field notes and reviewer evidence',()=>{
 for(const mode of ['compare','review','plan']){
  const s=evidenceOutput(mode,[row,later]);
  assert.match(s,/1 篇文献，2 项结果/);
  assert.match(s,/辨识准确率（训练结束）.*见表 3 〔PMID 123〕/);
  assert.match(s,/辨识速度（复测）.*见附表 〔PMID 123〕/);
  assert.match(s,/偏倚风险初评 · 有些担忧/);
  assert.match(s,/序列信息不足（第 5 页）/);
  assert.match(s,/初学者（第 2 页）/);
  assert.doesNotMatch(s,/私有原句|敏感段落|undefined|null/);
 }
});

test('different populations and missing notes do not imply pooled effects or absent findings',()=>{
 const second={...later,pmid:456,fields:[{key:'population',note:'专业人员'}],domains:[],overall:'待核实'};
 const compare=evidenceOutput('compare',[row,second]);
 assert.match(compare,/研究人群、结局、时点/);
 assert.match(compare,/对照 · 待核实/);
 assert.match(compare,/专业人员（出处待核实）/);
 const review=evidenceOutput('review',[row,second]);
 assert.match(review,/综合讨论/);
 assert.match(review,/1 项结果的总体风险待核实/);
 assert.match(review,/随机过程存在初评疑点.*〔PMID 123〕/);
 assert.doesNotMatch(review,/随机过程存在初评疑点.*〔PMID 456〕/);
 assert.match(review,/不据摘记合并效应/);
});

test('incomplete reviewer basis or other trial design cannot inherit an overall grade',()=>{
 for(const design of ['个体随机平行组','交叉试验','整群随机']){
  const r={...row,target:{...target,design}};
  if(design===target.design)r.domains=row.domains.map(d=>({...d,review:{...d.review,basis:''}}));
  const s=evidenceOutput('review',[r]);
  assert.match(s,/偏倚风险初评 · 待核实/);
  assert.match(s,/出处待核实|洗脱|聚类校正/);
 }
});

test('plan distinguishes selected evidence from prospective decisions and execution suggestions',()=>{
 const s=evidenceOutput('plan',[row]);
 for(const term of ['P 人群 · 初学者','I 干预 · 图形训练','C 对照 · 常规练习','O 结局 · 辨识准确率','偏倚防控','分配隐藏','访视','统计','敏感性分析','来源审核'])assert.ok(s.includes(term));
 assert.throws(()=>evidenceOutput('review',[]));
 assert.throws(()=>evidenceOutput('other',[row]));
});
