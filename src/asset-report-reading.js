// Reading projection only. Keep the immutable Markdown for export, verification and quote offsets.
const decimals=new Intl.NumberFormat('en-US',{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2});
const measurements=new Set(['最小值','最大值','均值','平均值','中位数','样本标准差','标准差']);
export function measurement(raw){
 if(!/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(raw))return raw;
 const n=Number(raw);
 if(!Number.isFinite(n)||(!n&&/[1-9]/.test(raw.split(/e/i)[0])))return raw;
 if(n!==0&&Math.abs(n)<0.005)return n.toExponential(2);
 return decimals.format(n===0?0:raw);
}
function cells(line){
 const s=line?.trim();
 return s?.startsWith('|')&&s.endsWith('|')&&!s.includes('\\|')?s.slice(1,-1).split('|').map(v=>v.trim()):[];
}
const row=values=>'| '+values.join(' | ')+' |';
const group='组别/时点|有效/适用|均值|中位数|样本标准差|最小–最大';
const legacy='指标|结果|固定结果路径';
const appendix=/^## (?:可复核附录|可复核来源)\s*$/;
function heading(label,index){
 // A legacy table names its column only by storage key; never guess a clinical name.
 if(/^[A-Za-z][\w-]*$/.test(label))return '指标 '+index;
 return label.replace(/ · 复查（RECHECK）$/,' · 复查').replace(/ · 配对变化（RECHECK 复查减基线）$/,' · 配对变化（复查减基线）');
}
export function assetReportReading(md){
 if(!md)return null;
 const lines=md.split(/\r?\n/);
 const result=[];
 let count=0,fence=null,technical=false;
 for(let i=0;i<lines.length;i++){
  let line=lines[i];
  if(fence){result.push(line);if(fence.test(line))fence=null;continue;}
  const marker=/^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
  if(marker){fence=new RegExp('^ {0,3}'+marker[0]+'{'+marker.length+',}\\s*$');result.push(line);continue;}
  if(technical&&/^#{1,2} /.test(line))technical=false;
  if(technical)continue;
  if(appendix.test(line)&&/^(?:受试者数固定结果路径：|- 方法运行：|整课题运行组：)/.test(lines[i+2]??'')){technical=true;continue;}
  const columns=cells(line),layout=columns.join('|'),divider=cells(lines[i+1]);
  if(['指标|结果',legacy,group].includes(layout)&&divider.length===columns.length&&divider.every(v=>/^:?-{3,}:?$/.test(v))){
   const rows=[];
   while(true){
    const next=cells(lines[i+2+rows.length]);
    if(next.length!==columns.length)break;
    rows.push(next);
   }
   if(rows.length){
    const isGroup=layout===group;
    const old=layout===legacy;
    count++;
    if(old&&/^## [\w-]+$/.test(result.at(-2)))result[result.length-2]='## 指标 '+count;
    result.push(row(old?columns.slice(0,2):columns),row(old?divider.slice(0,2):divider));
    for(const values of rows){
     if(isGroup){
      for(let j=2;j<=4;j++)values[j]=measurement(values[j]);
      values[5]=values[5].split(' – ').map(measurement).join(' – ');
     }else if(measurements.has(values[0]))values[1]=measurement(values[1]);
     result.push(row(old?values.slice(0,2):values));
    }
    i+=1+rows.length;
    continue;
   }
  }
  if(/^## .+/.test(line)&&lines[i+2]?.startsWith('单位：')&&cells(lines[i+4]).join('|')==='指标|结果'){
   const label=line.slice(3);
   if(label.includes('RECHECK')||/^v\d+(_[a-z0-9_]+)?$/i.test(label))line='## '+heading(label,count+1);
  }
  if(/^受试者数：\d+/.test(line))line=line.replace(/（固定结果路径：`rowCount`）$/,'');
  if(line.startsWith('数字逐项复制已确认Worker原值，'))continue;
  if(line.startsWith('配对Δ = '))line=line.replace('；固定双端修订，派生版本为paired-followup-minus-baseline-v1。','。');
  result.push(line);
 }
 return count&&result.join('\n')!==lines.join('\n')?result.join('\n'):null;
}
