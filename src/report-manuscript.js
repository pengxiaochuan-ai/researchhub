import {verifiedReportDetail} from './formal-reports-session.js';
import {verifiedFullReportDetail} from './full-study-reports-session.js';

// S10 revalidates study access and the sealed report with the server on open.
// Only rephrase the fixed table templates. Never recalculate or round values.
const entities={'&#60;':'<','&#62;':'>','&#96;':'`','&#124;':'|','&amp;':'&'};
const decode=text=>text.replace(/&#(?:60|62|96|124);|&amp;/g,token=>entities[token]);
const number=/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/;
const count=/^(?:0|[1-9]\d*)$/;
const fields=['总数','有记录数','缺失数','最小值','最大值','均值','中位数','样本标准差'];
const flags=['总数','有记录数','缺失数','是','否'];
function cells(row){return row.slice(2,-2).split(' | ');}
function descriptive(rows,legacy){
 const metrics=rows.map(cells);
 const names=metrics.length===fields.length?fields:flags;
 if(metrics.length!==names.length)return null;
 for(const [i,metric] of metrics.entries()){
  const [name,value]=metric;
  if(metric.length!==(legacy?3:2)||name!==names[i])return null;
  if(i<3||names===flags){
   if(!count.test(value))return null;
  }else if(value!=='不可估计'&&!number.test(value))return null;
 }
 const [total,observed,missing,...stats]=metrics.map(([,v])=>v);
 const summary=names===flags?'“是”'+stats[0]+'，“否”'+stats[1]:
  '均值为'+stats[2]+'，中位数为'+stats[3]+'，样本标准差为'+stats[4]+'，最小值为'+stats[0]+'，最大值为'+stats[1];
 return '共 '+total+' 例，有记录 '+observed+' 例，缺失 '+missing+' 例。'+summary.replaceAll('为不可估计','不可估计')+'。';
}
function groupRow(row){
 const cols=cells(row);
 if(cols.length!==6||!/^\d+\/\d+$/.test(cols[1]))return null;
 const [group,n,mean,median,sd,range]=cols;
 const label=group+'（有效/适用 '+n+'）';
 if(['不适用','无有效值'].includes(mean)&&cols.slice(2).every(s=>s===mean))return label+mean+'。';
 const bounds=range.split(' – ');
 if(bounds.length!==2||![mean,median,sd,...bounds].every(v=>v==='不可估计'||number.test(v)))return null;
 return label+'的均值为'+mean+'，中位数为'+median+'，样本标准差'+(sd==='不可估计'?sd:'为'+sd)+'，范围为'+range+'。';
}
function cited(lines,start,end,text){
 return {text:decode(text),startLine:start+1,endLine:end+1,quote:lines.slice(start,end+1).join('\n')};
}

export async function reportManuscript(report,scope){
 if(!['approved','released'].includes(report?.status)||report.reviews?.at(-1)?.decision!=='approved')return null;
 const full=!!report.runGroupId;
 if(!await (full?verifiedFullReportDetail:verifiedReportDetail)(report,scope))return null;
 const lines=report.contentMd.split('\n');
 const end=lines.findIndex(s=>s==='## 可复核来源'||s==='## 可复核附录');
 if(end<0)return null;
 const appendix=lines.slice(end);
 if(!appendix.includes(full?'整课题运行组：'+report.runGroupId:'- 方法运行：'+report.runId)||
    !appendix.includes(full?'根快照：'+report.snapshotId:'- 分析快照：'+report.snapshotId))return null;
 const sections=[];
 for(let i=0;i<end;i++)if(lines[i].startsWith('## '))sections.push(i);
 const [first,second]=sections;
 if(!second||lines[first]!== (full?'## 研究场景':'## 分析范围'))return null;
 const method=lines.slice(first+1,second).filter(Boolean);
 if(!method.length||!lines[0].includes('合成'))return null;
 if(!full&&(!method.includes('统计单位：受试者。仅提供汇总统计，不含个体行数据。')||
    !method.some(s=>/^受试者数：\d+(?:（固定结果路径：`rowCount`）)?$/.test(s))))return null;
 const intro=lines[0].replace(/^> /,'')+(full?
   method.filter(s=>!s.startsWith('数字逐项复制')).map(s=>s.replace('，派生版本为paired-followup-minus-baseline-v1。','。')).join(''):
   '本研究以受试者为统计单位，采用描述统计汇总各指标。'+method.filter(s=>!s.startsWith('统计单位')).map(s=>s.replace(/（固定结果路径：.*$/,'').replace(/^受试者数：(\d+)$/,'受试者数为 $1 例。')).join(''));
 const methods=[cited(lines,0,second-1,intro)];
 if(full){
  if(lines[second]!=='## 模拟假设'||!sections[2])return null;
  const assumptions=lines.slice(second+1,sections[2]).filter(Boolean);
  if(assumptions.length)methods.push(cited(lines,second,sections[2]-1,'模拟假设为'+assumptions.map(s=>s.replace(/^- /,'')).join('、')+'。'));
 }
 if(!full){
  // A paired report's approved labels carry the direction and visit code.
  const change=sections.find(i=>/^## .+ · 配对变化（[-A-Za-z0-9_]+ 复查减基线）$/.test(lines[i]));
  if(change&&appendix.some(s=>/^变量标识：[-A-Za-z0-9_]+_change$/.test(s))){
   methods.push(cited(lines,change,change,'配对变化按同一受试者的复查值减去基线值计算。'));
  }
 }
 const results=[];
 for(let i=full?2:1;i<sections.length;i++){
  const start=sections[i],stop=sections[i+1]??end;
  const title=lines[start].slice(3),body=lines.slice(start+1,stop);
  const index=body.findIndex(s=>s.startsWith('| '));
  if(full&&title==='模态来源登记'){
   const scopeText=body.find(s=>s.startsWith('模态仅呈现'));
   if(!scopeText)return null;
   if(index>=0&&(body[index]!=='| 根快照登记项 | 原记录值 |'||body.slice(index+2).filter(Boolean).some(s=>!/^\| [^|]+ \| \d+ \|$/.test(s))))return null;
   const counts=index<0?body.find(s=>s.startsWith('当前固定来源')):body.slice(index+2).filter(Boolean).map(s=>cells(s).join('为')).join('，');
   if(!counts)return null;
   results.push(cited(lines,start,stop-1,scopeText+counts.replace(/。?$/,'。')));
   continue;
  }
  if(index<0||!body[index+1]?.startsWith('| --- '))return null;
  const firstRow=start+1+index+2,rows=[];
  while(firstRow+rows.length<stop&&lines[firstRow+rows.length].startsWith('| '))rows.push(lines[firstRow+rows.length]);
  if(!rows.length||rows.some(s=>!s.endsWith(' |')))return null;
  const unit=body.find(s=>s.startsWith('单位：'));
  const scopeLine=body.find(s=>s.startsWith('测量范围：'));
  const prefix=title+(unit?'（'+unit+'）':'')+'。'+(scopeLine?scopeLine.replace(/。?$/,'。'):'');
  if(full){
   if(body[index]!=='| 组别/时点 | 有效/适用 | 均值 | 中位数 | 样本标准差 | 最小–最大 |')return null;
   const details=lines.slice(firstRow+rows.length,stop).filter(Boolean);
   if(details.length!==rows.length||details.some((s,i)=>!s.startsWith(cells(rows[i])[0]+'：人群')))return null;
   const summary=rows.map(groupRow);
   if(summary.some(s=>!s))return null;
   results.push(cited(lines,start,stop-1,prefix+summary.join('')));
  }else{
   if(!['| 指标 | 结果 |','| 指标 | 结果 | 固定结果路径 |'].includes(body[index]))return null;
   const summary=descriptive(rows,body[index].includes('固定结果路径'));
   if(!summary)return null;
   results.push(cited(lines,start,firstRow+rows.length-1,prefix+summary));
  }
 }
 if(!results.length)return null;
 return {methods,results,version:report.versionNo,contentHash:report.contentHash,artifactId:report.artifactId};
}

export const citation=part=>'〔原文第'+part.startLine+'–'+part.endLine+'行〕';
export function manuscriptLines(draft){
 return ['方法',...draft.methods.map(p=>p.text+citation(p)),'结果',...draft.results.map(p=>p.text+citation(p))];
}
export function manuscriptDifferences(draft,edited){
 const original=manuscriptLines(draft);
 const lines=edited.replace(/\r\n?/g,'\n').split('\n');
 const changes=[];
 for(let i=0;i<Math.max(original.length,lines.length);i++){
  if(original[i]!==lines[i])changes.push({line:i+1,original:original[i],edited:lines[i]});
 }
 return changes;
}
