import {captureModes} from '../../src/questionnaire-h5-session.js';
import React,{useState} from 'react';
import {Button} from './Components.jsx';
import {weekSchedule,missingText,statisticsOutline} from '../../src/formal-preparation-fill.js';

export function TextReuse({draft,source,change}){
 const fields=Object.keys(missingText(draft,source));
 if(!fields.length)return null;
 const labels={title:'名称',purpose:'目的',methodsSummary:'方法',populationSummary:'人群',statisticsSummary:'统计计划'};
 return <div className="ep-actions">
  <Button onClick={()=>change(d=>Object.assign(d,missingText(d,source)))}>沿用执行版 v{source.versionNumber} 的文字</Button>
  <span>仅补空白的{fields.map(key=>labels[key]).join('、')}。请重新核对结局、访视和统计计划。</span>
 </div>;
}

export function StatisticsFill({draft,data,change}){
 const [generated,setGenerated]=useState('');
 const outline=statisticsOutline(draft,data);
 if(generated&&draft.statisticsSummary===generated){
  const current=statisticsOutline({...draft,statisticsSummary:''},data);
  return generated===current?<p role="status">已带入提纲。请补充分析人群、比较方法及缺失处理。</p>
   :<p role="alert">人群、结局或访视已变更。已保留原统计提纲，请核对调整。</p>;
 }
 if(!outline)return null;
 return <div className="ep-actions">
  <Button onClick={()=>{setGenerated(outline);change(d=>{d.statisticsSummary=outline;});}}>带入统计提纲</Button>
  <span>按当前填写的人群和结局带入。分析人群、比较方法及缺失处理请另行填写。</span>
 </div>;
}

export function VisitSchedule({change}){
 const [weeks,setWeeks]=useState(''),[before,setBefore]=useState(''),[after,setAfter]=useState('');
 const {visits,error}=weekSchedule(weeks,before,after);
 return <details>
  <summary>按入组周次批量添加访视</summary>
  <div className="ep-grid" onKeyDown={e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT')e.preventDefault();}}>
   <label className="ep-label">入组后第几周（0 为基线）<input value={weeks} maxLength={1200} placeholder="例如 0、2、4、8" onChange={e=>setWeeks(e.target.value)}/></label>
   <label className="ep-label">统一提前天数<input inputMode="numeric" value={before} maxLength={6} onChange={e=>setBefore(e.target.value)}/></label>
   <label className="ep-label">统一延后天数<input inputMode="numeric" value={after} maxLength={6} onChange={e=>setAfter(e.target.value)}/></label>
  </div>
  {weeks.trim()&&<p role="status">{error||visits.map(v=>v.name).join('、')+'。均为必访、不重复，可逐次调整。'+(before===''||after===''?'送审前需填提前和延后天数，限当天请填 0。':'')}</p>}
  <Button disabled={!visits} onClick={()=>change(d=>{if(!d.visitPlans.length)d.visitPlans=visits;})}>
   {visits?'添加这 '+visits.length+' 次访视':'按周次添加'}
  </Button>
 </details>;
}

export function PrepJump({target,children}){
 function jump(){
  const field=document.getElementById('prep-'+target);
  field?.focus({preventScroll:true});
  field?.scrollIntoView({block:'center'});
 }
 return <Button onClick={jump}>{children}</Button>;
}

export function PrepLinks({saved}){
 return <div className="ep-actions" role="group" aria-label="跳到配置项">
  <PrepJump target="visits">安排访视与量表</PrepJump>
  <PrepJump target="outcomes">选择结局</PrepJump>
  <PrepJump target="save">{saved?'核对审核条件':'前往保存'}</PrepJump>
 </div>;
}

const anchors={enrollment:'入组',randomization:'随机分组',first_intervention:'首次干预',intervention_start:'干预开始',previous_visit:'上次访视'};
export function VisitSummary({visits}){
 if(!visits.length)return <p>暂无访视安排。</p>;
 return <section aria-label="访视安排明细">{visits.map((v,i)=>{
  const anchor=v.anchor==='custom_event'?v.anchorEventKey:anchors[v.anchor];
  const day=v.targetDayOffset;
  const when=!anchor||day==null?'时点待确认':anchor+(day===0?'当天':day<0?'前 '+(-day)+' 天':'后 '+day+' 天');
  return <details key={v.id??i}>
   <summary><strong>{v.name||'访视 '+(i+1)}</strong> · {when} · {v.required?'必访':'选访'} · {v.requirements.length} 项采集要求</summary>
   <p>访视标识 {v.code||'待确认'} · 顺序 {v.sequence??'待确认'} · {v.allowRepeat?'允许重复':'不重复'}</p>
   <p>起始事件 {anchor||'待确认'} · 相对起始日 {v.targetDayOffset??'待确认'} · 允许提前 {v.windowBeforeDays??'待确认'} 天、延后 {v.windowAfterDays??'待确认'} 天</p>
   {!!v.requirements.length&&<ul>{v.requirements.map((r,j)=><li key={r.id??j}>{r.name} · {r.required?'必采':'选采'}
    {r.kind==='form_response'&&' · '+(captureModes(r.config).map(m=>m==='researcher'?'研究人员录入':'受试者自填').join(' / ')||'填写方式待核对')}
   </li>)}</ul>}
  </details>;
 })}</section>;
}
