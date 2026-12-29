import React,{useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {blankVariables,calibrationVariables,checkParameters,checkProposal,matchedKinds,features,featureFields,kinds} from '../../src/feature-pairs.js';

export function ParameterFields({kind,item,update}){
 const meta=features[kind];
 return <fieldset>
  <legend>{meta.name} · {meta.metric}（{meta.unit}）</legend>
  <div className="ep-grid">
   {featureFields(kind).map(({key,name,numeric,part})=>{
    const id=[kind,part,key].join('-');
    const change=e=>{
     const value=e.currentTarget.value;
     update(part,key,numeric&&value!==''?Number(value):value);
    };
    return <label className="ep-label" key={id}>{name}
     {key==='pcmBits'?<select data-field={id} onChange={change} value={item[part][key]??''}>
      <option value="">选择位深</option><option value={16}>16 位</option><option value={24}>24 位</option>
     </select>:<input data-field={id} value={item[part][key]??''} onChange={change}
      {...numeric?{type:'number',min:0,step:'any'}:{type:'text',maxLength:96}}/>}
    </label>;
   })}
  </div>
 </fieldset>;
}
export function ParameterDetails({variables}){
 return <details>
  <summary>核对采集条件与算子版本</summary>
  {kinds.map(k=><section key={k} aria-label={features[k].name+'采集条件'}>
   <strong>{features[k].name} · {features[k].metric}（{features[k].unit}）</strong>
   <p>算子版本　{features[k].operator}</p>
   <dl className="fp-settings">
    {featureFields(k).map(({part,key,name})=><div key={part+key}><dt>{name}</dt><dd>{variables[k][part][key]}</dd></div>)}
   </dl>
  </section>)}
 </details>;
}

export function ParameterSummary({variables}){
 const {tongue,audio,eeg}=variables;
 return <>
  <p><strong>舌图</strong>　从第 {tongue.selection.x} 列、第 {tongue.selection.y} 行起，选区 {tongue.selection.width} × {tongue.selection.height} 像素，计算这一区域内所有像素的红色分量（R）平均值，范围为 0 至 255。</p>
  <p><strong>语音</strong>　从采样点 {audio.selection.start} 起取 {audio.conditions.samples} 点，测量稳态有声片段基频。</p>
  <p><strong>脑电</strong>　{eeg.conditions.leadId} 导联，从采样点 {eeg.selection.start} 起取 {eeg.conditions.samples} 点，频带 {eeg.conditions.lowHz} 至 {eeg.conditions.highHz} Hz（不含上限）。</p>
  <p className="ep-helper">图像坐标和采样点均从 0 开始。同一套参数用于所选受试者的两次访视。</p>
 </>;
}
export function FeatureProposal({view,onChange,draft,blocked,request}){
 const [issue,setIssue]=useState(null),host=useRef(null),parameters=useRef(null);
 const {variables,subjectIds,visits,reason}=draft;
 const update=patch=>{setIssue(null);onChange({...draft,...patch,dirty:true});};
 const empty=kinds.every(k=>Object.keys(variables[k].conditions).length===1&&!Object.keys(variables[k].selection).length);
 function submit(){
  const definition={visits,subjectIds,variables};
  const problem=checkProposal(definition,view)||(!reason.trim()?{field:'reason',message:'请填写申请理由。'}:null);
  if(problem){
   setIssue(problem);
   if(parameters.current&&!['visits','subjects','reason'].includes(problem.field))parameters.current.open=true;
   const field=host.current.querySelector('[data-field="'+problem.field+'"]');
   field?.focus();return;
  }
  request({action:'submit',reason:reason.trim(),protocolVersionId:view.protocolVersionId,definition});
 }
 return <fieldset ref={host} disabled={blocked} className="fp-proposal">
  <legend>新建特征计划</legend>
  {view.fixedPair?<p>按方案配对　{view.visits[0].name} → {view.visits[1].name}</p>:<div className="ep-grid">
   {['首次访视','复查访视'].map((label,index)=><label className="ep-label" key={label}>{label}
    <select data-field={index===0?'visits':'followUp'} value={visits[index]} onChange={e=>{
     const next=[...visits];next[index]=e.target.value;
     if(index===0&&view.visits.findIndex(v=>v.code===next[1])<=e.target.selectedIndex-1)next[1]='';
     update({visits:next});
    }}>
     <option value="">选择访视</option>
     {view.visits.map((v,i)=><option key={v.code} value={v.code} disabled={index===1?i<=view.visits.findIndex(v=>v.code===visits[0]):i===view.visits.length-1}>{v.name}</option>)}
    </select>
   </label>)}
  </div>}
  <fieldset>
   <legend>受试者 · 已选 {subjectIds.length} 名（最多 24 名）</legend>
   {visits.every(Boolean)&&view.subjects.some(s=>s.slots)&&<p className="ep-helper">初筛仅核对本人归档和已完成访视。缺项可保留在名册中，最终按获批条件和提取结果配对。</p>}
   <div className="fp-subjects">
    {view.subjects.map((s,i)=><label className="ep-checkbox" key={s.id}>
     <input type="checkbox" data-field={i===0?'subjects':undefined} checked={subjectIds.includes(s.id)}
      disabled={subjectIds.length>=24&&!subjectIds.includes(s.id)}
      onChange={e=>update({subjectIds:e.target.checked?[...subjectIds,s.id]:subjectIds.filter(id=>id!==s.id)})}/>{s.code}
     {s.slots&&visits.every(Boolean)&&<span> · {matchedKinds(s.slots,visits).map(k=>features[k].name).join('、')||'暂无配对原件'}</span>}
    </label>)}
   </div>
  </fieldset>
  <h4>特征参数</h4>
  {view.fixedVariables?<><p>已沿用方案固定的设备与提取参数。</p>
   <ParameterSummary variables={variables}/>
   <ParameterDetails variables={variables}/>
  </>:<>
  {empty?<><p>请按本次采集协议填写。示例仅用于合成色卡、稳态音和已知频带信号。</p>
   <Button onClick={()=>update({variables:calibrationVariables()})}>填入合成校准参数</Button></>:
   !checkParameters(variables)&&<ParameterSummary variables={variables}/>}
  <details ref={parameters}>
   <summary>填写或核对三种原件的参数</summary>
   <p>使用 sRGB 舌图的局部区域、单声道语音和以微伏记录的单次脑电。标识使用字母、数字、下划线或短横线。</p>
   {kinds.map(k=><ParameterFields key={k} kind={k} item={variables[k]} update={(part,key,value)=>{
    update({variables:{...variables,[k]:{...variables[k],[part]:{...variables[k][part],[key]:value}}}});
   }}/>)}
  </details>
  </>}
  <label className="ep-label">申请理由
   <textarea data-field="reason" value={reason} maxLength={500} onChange={e=>update({reason:e.target.value})}/>
  </label>
  {issue&&<p className="ep-error" role="alert">{issue.message}</p>}
  <Button primary onClick={submit}>提交特征计划</Button>
 </fieldset>;
}

export function initialProposal(view){
 return {
  protocolVersionId:view.protocolVersionId,variables:view.fixedVariables?structuredClone(view.fixedVariables):blankVariables(),visits:view.visits.length===2?view.visits.map(v=>v.code):['',''],
  subjectIds:[],reason:'',dirty:false
 };
}
