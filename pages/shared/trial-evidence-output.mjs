import {summarizeRisk} from '../../server/ai-agent/trial-risk.mjs';

const titles={compare:'文献比较',review:'文献综述草稿',plan:'研究方案草稿'};
const fields={population:'研究人群',intervention:'干预',comparator:'对照',outcomes:'结局指标',limitations:'研究局限'};
const domains={randomization:'随机过程',deviations:'偏离预定干预',missing:'结局缺失',measurement:'结局测量',reporting:'选择性报告'};
const pending='待核实';
const text=value=>String(value??'').trim().replace(/\s+/gu,' ');
const show=value=>text(value)||pending;
const cite=row=>'〔PMID '+row.pmid+'〕';

function prepare(row){
 const notes=Object.fromEntries(row.fields.map(f=>[f.key,f]));
 const reviews=Object.keys(domains).map(key=>{
  const domain=row.domains.find(d=>d.key===key);
  const {grade,basis,reason}=domain?.review??{};
  return {key,label:domain?.label||domains[key],basis:text(basis),reason:text(reason),location:text(domain?.location),
   grade:text(basis)&&text(reason)?show(grade):pending};
 });
 // Never upgrade a stored judgment or carry it across result definitions.
 const t=row.target;
 const complete=['outcome','time','comparison','effect','result'].every(k=>text(t[k]));
 const summary=summarizeRisk(reviews,Object.fromEntries(reviews.map(d=>[d.key,d])),row.combined);
 const overall=complete&&t.design==='个体随机平行组'&&row.overall===summary?summary:pending;
 return {...row,notes,reviews,overall};
}

function note(row,key){
 const field=row.notes[key];
 return show(field?.note)+(text(field?.location)?'（'+text(field.location)+'）':'（出处待核实）');
}

function result(row,mode){
 const t=row.target;
 const lines=[show(row.title)+' '+cite(row)+(row.doi?' · DOI '+text(row.doi):''),
  show(t.design)+' · '+show(t.effect)+' · '+show(t.comparison)];
 if(mode==='review'){
  lines.push('研究人群为'+note(row,'population')+'，干预为'+note(row,'intervention')+'，对照为'+note(row,'comparator')+'。',
   '结局指标为'+note(row,'outcomes')+'。研究局限为'+note(row,'limitations')+'。');
 }else{
  const labels=mode==='plan'?['P 人群','I 干预','C 对照','O 结局','研究局限']:Object.values(fields);
  Object.keys(fields).forEach((k,i)=>lines.push(labels[i]+' · '+note(row,k)));
 }
 lines.push(show(t.outcome)+'（'+show(t.time)+'） · 结果摘记或位置 · '+show(t.result)+' '+cite(row),
  '该结果的偏倚风险初评 · '+row.overall);
 const missing=[];
 for(const d of row.reviews){
  if(d.grade===pending&&!d.basis&&!d.reason&&!d.location){missing.push(d.label);continue;}
  lines.push('• '+d.label+' · '+d.grade+' · '+(d.reason||'理由待补')+'（'+(d.basis||'出处待核实'+(d.location?'，可查 '+d.location:''))+'）');
 }
 if(missing.length)lines.push('待核实 · '+missing.join('、'));
 if(text(row.combined))lines.push('综合判断理由 · '+text(row.combined));
 if(t.design==='交叉试验')lines.push('按交叉设计另核顺序、时期、洗脱与残留效应。');
 if(t.design==='整群随机')lines.push('按整群设计另核分配后招募、整群脱落与聚类校正。');
 return lines.join('\n');
}

function comparison(rows){
 const dimensions={研究人群:r=>r.notes.population?.note,干预:r=>r.notes.intervention?.note,对照:r=>r.notes.comparator?.note,
  比较组:r=>r.target.comparison,结局:r=>r.target.outcome,时点:r=>r.target.time,效应目标:r=>r.target.effect,试验设计:r=>r.target.design};
 const different=[],missing=[];
 for(const [name,read] of Object.entries(dimensions)){
  const values=rows.map(r=>text(read(r)));
  if(values.some(v=>!v))missing.push(name);
  if(new Set(values.filter(Boolean)).size>1)different.push(name);
 }
 return [
  different.length&&different.join('、')+'的摘记表述不同，需分层核对适用范围和可比性。',
  missing.length&&'比较前还需补核'+missing.join('、')+'。',
  '先核对是否来自同一试验。不同人群、结局或时点分别叙述，不据摘记合并效应或推断疗效。'
 ].filter(Boolean).join('\n');
}

function synthesis(rows){
 const lines=['综合讨论'];
 for(const [key,label] of Object.entries(domains)){
  const flagged=rows.filter(r=>r.reviews.some(d=>d.key===key&&['高风险','有些担忧'].includes(d.grade)));
  if(flagged.length)lines.push(label+'存在初评疑点，需逐结果复核 '+flagged.map(r=>show(r.target.outcome)+'（'+show(r.target.time)+'）'+cite(r)).join('、')+'。');
 }
 const n=rows.filter(r=>r.overall===pending).length;
 if(n)lines.push('有 '+n+' 项结果的总体风险待核实。缺项不能视为低风险。');
 lines.push(comparison(rows));
 return lines.join('\n');
}

const plan=[
 '拟议执行安排 · 以下为设计建议，待课题组确认',
 '研究问题 · 从下列候选 PICO 中选择与目标人群相符的一组，明确干预相对对照在指定时点对主要结局的影响。跨文献选取要素前先核实适用条件。',
 '偏倚防控 · 若采用随机分组，预设序列生成与分配隐藏，尽量由不知分组的人员评价结局。预先登记主要结局、时点和分析方法，保留方案偏离记录。',
 '访视 · 基线核对同意、入排标准并测量主要结局。干预期间记录实际暴露、依从性和合并干预。在选定时点按同一方法复测，分组记录失访及原因。',
 '统计 · 预先区分按随机分配或按实际依从的效应。连续结局可考虑校正基线的组间差，二分类结局可考虑风险比或风险差，报告区间估计。按设计处理重复测量或聚类，预设缺失数据处理和敏感性分析。',
 '候选 PICO 与依据 · 须经来源审核后方可纳入正式方案'
].join('\n');

export function evidenceOutput(mode,records){
 if(!Object.hasOwn(titles,mode)||!Array.isArray(records)||!records.length)throw new Error('请选择用途和有效的文献记录。');
 const rows=records.map(prepare);
 const count=new Set(rows.map(r=>String(r.pmid))).size;
 const parts=[titles[mode]+' · '+count+' 篇文献，'+rows.length+' 项结果',
  '依据个人全文摘记。偏倚风险为结果级初评，须对照原文、注册记录及分析计划独立复核。仅有页码或表号时仍需查阅原文。'];
 if(mode==='plan')parts.push(plan);
 if(mode==='compare')parts.push(comparison(rows));
 parts.push(...rows.map(r=>result(r,mode)));
 if(mode==='review')parts.push(synthesis(rows));
 return parts.join('\n\n');
}
