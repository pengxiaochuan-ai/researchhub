import React,{useState} from 'react';
import {displayAnalysisCell} from '../../src/formal-analysis-session.js';
import {displayPairedMean} from '../../src/formal-methods-session.js';
import './paired-result-charts.css';

const signed=value=>value>0?'+'+value:String(value);

// Keep text outside the plot so narrow cards can't shrink labels. The change
// axis always has a true zero. Constant observations need only one tick.
function scale(rows,delta){
 const extent=Math.max(...rows.map(r=>Math.abs(r.change)));
 const values=rows.flatMap(r=>[r.baseline.value,r.followup.value]);
 const min=delta?-extent:Math.min(...values),max=delta?extent:Math.max(...values);
 const span=max-min;
 const position=value=>{
  if(min===max)return '50%';
  const fraction=Number.isFinite(span)?(value-min)/span:(value/2-min/2)/(max/2-min/2);
  return fraction*100+'%';
 };
 return {min,max,position};
}

function Plot({rows,unit,delta=false}){
 const {min,max,position}=scale(rows,delta);
 const title=delta?'差值图':'个体配对图';
 return <figure className="pair-chart">
  <figcaption>{title}（{unit}）</figcaption>
  {delta?<p>复查减基线{max!==min&&' · 左减右增'}</p>:<p><i className="pair-start"/>基线　<i className="pair-end"/>复查</p>}
  {rows.map(r=>{
   const a=delta?0:r.baseline.value,b=delta?r.change:r.followup.value;
   const text=delta?signed(b):a+' → '+b;
   const label='第 '+r.row+' 行，'+(delta?'差值 '+text:'基线 '+a+'，复查 '+b)+'（'+unit+'）';
   return <div key={r.row} className="pair-line" role="img" aria-label={label} title={label}>
    <span>行 {r.row}</span>
    <div className="pair-axis">
     <span className="pair-segment" style={{left:position(Math.min(a,b)),right:'calc(100% - '+position(Math.max(a,b))+')'}}/>
     {delta?<span className="pair-zero"/>:<i className="pair-start" style={{left:position(a)}}/>}
     <i className={delta?'pair-delta':'pair-end'} style={{left:position(b)}}/>
    </div>
    <span>{text}</span>
   </div>;
  })}
  <div className="pair-line" aria-hidden="true">
   <div className="pair-ticks">
    {min===max?<span>{min}</span>:<><span>{min}</span>{delta&&<span>0</span>}<span>{max}</span></>}
   </div>
  </div>
 </figure>;
}

function Values({rows,unit,visitCode}){
 return <details>
  <summary>核对逐行数据和缺失</summary>
  <p>行号与本次固定数据顺序一致。任一时点缺失，该行不计入配对变化。</p>
  <div className="fm-table-scroll" tabIndex={0} role="region" aria-label="配对逐行数据">
   <table>
    <caption>本次固定快照（{unit}）</caption>
    <thead><tr><th scope="col">行号</th><th scope="col">基线</th><th scope="col">复查（{visitCode}）</th><th scope="col">复查减基线</th></tr></thead>
    <tbody>{rows.map(r=><tr key={r.row}>
     <th scope="row">{r.row}</th><td>{displayAnalysisCell(r.baseline)}</td><td>{displayAnalysisCell(r.followup)}</td>
     <td>{r.change===null?'未配对':signed(r.change)}</td>
    </tr>)}</tbody>
   </table>
  </div>
 </details>;
}

export default function PairedResultCharts({plots,label}){
 const [key,select]=useState(plots[0].variable.key);
 const plot=plots.find(p=>p.variable.key===key)??plots[0];
 const {rows,variable,change,visitCode}=plot;
 const unit=variable.unit??'单位未声明';
 const included=rows.filter(r=>r.change!==null);
 const skipped=rows.filter(r=>r.change===null);
 return <div className="fm-paired-charts">
  {plots.length>1&&
   <label className="ep-label">查看指标
    <select value={variable.key} onChange={e=>select(e.target.value)} title={label(variable)}>
     {plots.map(p=><option key={p.variable.key} value={p.variable.key}>{label(p.variable)}</option>)}
    </select>
   </label>}
  <div key={variable.key}>
   <p role="status">{plots.length===1&&<strong>{label(variable)} · </strong>}基线至复查（{visitCode}）</p>
   <p>{change.observed} 人完成配对，{change.missing} 人未配对。{change.observed>0?
    <>平均差值 <strong>{displayPairedMean(change.mean)}{variable.unit??''}</strong>。</>:'没有可计算的配对差值。'}</p>
   {skipped.map(r=><p key={r.row}>行 {r.row} 未配对，{[r.baseline.missing&&'基线'+displayAnalysisCell(r.baseline),r.followup.missing&&'复查'+displayAnalysisCell(r.followup)].filter(Boolean).join('，')}。</p>)}
   {included.length>0&&<>
    <Plot rows={included} unit={unit}/>
    <Plot rows={included} unit={unit} delta/>
    <p>只描述完整配对的变化，不能据此推断疗效或统计显著性。</p>
   </>}
   <Values rows={rows} unit={unit} visitCode={visitCode}/>
  </div>
 </div>;
}
