import FeatureAccess from './FeatureAccess.jsx';
import React,{useEffect,useState} from 'react';
import {Button} from './Components.jsx';
import {ParameterFields,ParameterDetails,ParameterSummary} from './FeatureProposal.jsx';
import {blankVariables,calibrationVariables,checkParameters,kinds,features} from '../../src/feature-pairs.js';
import {createFormalClient} from '../../src/formal-preparation-session.js';

export function SetupReview({value,names}){
 if(!value?.variables)return null;
 const issue=checkParameters(value.variables);
 return <>
  <p>归档与申请　{names?.collector||'待核对'}　　独立审批与放行　{names?.reviewer||'待核对'}</p>
  {issue&&<p role="alert">{issue.message}</p>}
  <details>
   <summary>查看设备与提取参数</summary>
   {!issue&&<ParameterSummary variables={value.variables}/>}
   <ParameterDetails variables={value.variables}/>
  </details>
 </>;
}

function Person({label,people,selected,exclude,onChange}){
 return <label className="ep-label">{label}
  <select aria-label={label} value={selected} onChange={e=>onChange(e.target.value)}>
   <option value="">请选择</option>
   {selected&&!people.some(p=>p.id===selected)&&<option disabled value={selected}>原人选已不可用</option>}
   {people.map(p=><option key={p.id} disabled={p.id===exclude} value={p.id}>{p.name}</option>)}
  </select>
 </label>;
}
const formats={
 tongue:'请使用同一颜色校准的 8 位 RGB PNG，核对图像尺寸和选区。系统提取选区内像素的平均红色分量，无需手填色值。',
 audio:'使用单声道 PCM WAV（16 或 24 位），核对采样率和有声片段。',
 eeg:'使用单段 EEGLAB SET（MAT v5，含 µV 单位和导联名），外置数据须附 FDT。请核对导联、参考和静息频段。'
};
export default function FeatureSetup({studyId,value,onChange,readOnly=false}){
 const [epoch,refresh]=useState(0),[data,setData]=useState(null),[error,setError]=useState(false);
 const [management,setManagement]=useState(null);
 const setup=value??{collectorId:'',reviewerId:'',variables:blankVariables()};
 const {variables,collectorId,reviewerId}=setup;
 useEffect(()=>{
  const client=createFormalClient();let current=true;
  setData(null);setError(false);
  client.request('/research-studies/'+encodeURIComponent(studyId)+'/feature-personnel').then(result=>{
   if(result?.studyId!==studyId||!Array.isArray(result.collectors)||!Array.isArray(result.reviewers))throw Error();
   if(current){setData(result);setManagement(result.management??null);}
  }).catch(()=>{if(current){setError(true);setManagement(null);}});
  return ()=>{current=false;client.invalidate();};
 },[studyId,epoch]);
 const people=data?.studyId===studyId?data:null;
 const independent=people?.collectors.some(a=>people.reviewers.some(b=>a.id!==b.id));
 const assigned=collectorId&&reviewerId&&collectorId!==reviewerId&&people?.collectors.some(a=>a.id===collectorId)&&people.reviewers.some(b=>b.id===reviewerId);
 const issue=checkParameters(variables);
 const empty=kinds.every(k=>Object.keys(variables[k].conditions).length===1&&!Object.keys(variables[k].selection).length);
 const patch=next=>onChange({...setup,...next});
 if(readOnly)return <fieldset className="ep-feature-setup">
  <legend>原件归档与特征审批</legend>
  {error?<p role="alert">人员权限暂时无法核对，请重新读取方案。</p>:!people?<p>正在核对研究人员权限…</p>:
   !assigned&&<p role="alert">人员安排已不可用，请核对原归档人与独立审批人的权限。</p>}
  <SetupReview value={value} names={{collector:people?.collectors.find(a=>a.id===collectorId)?.name,
   reviewer:people?.reviewers.find(a=>a.id===reviewerId)?.name}}/>
  {management&&<a href="/pages/g03/">前往用户与权限核对采集授权</a>}
 </fieldset>;
 return <fieldset className="ep-feature-setup">
  <legend>首例采集前核验</legend>
  <p role="status">{assigned?'人员安排已核对':'人员待核对'} · {issue?'提取参数待核对':'三项提取参数已匹配'}</p>
  {people?<div className="ep-grid">
   <Person label="原件归档与特征申请" people={people.collectors} selected={collectorId} exclude={reviewerId} onChange={collectorId=>patch({collectorId})}/>
   <Person label="独立审批与放行" people={people.reviewers} selected={reviewerId} exclude={collectorId} onChange={reviewerId=>patch({reviewerId})}/>
  </div>:<p>{error?'暂时无法核对当前研究的人员，已保留输入。':'正在核对研究人员权限…'}</p>}
  {people&&!independent&&<p role="alert">当前研究缺少可独立配合的两人。请核对研究成员的访视、文件上传、岐研 AI 和分析权限，并安排另一位在用的租户管理员审批。</p>}
  {people&&independent&&!assigned&&<p>请指定同一人归档两次原件并提交申请，另一位管理员独立审批。</p>}
  <Button type="button" disabled={!people&&!error} onClick={()=>refresh(x=>x+1)}>重新核对人员</Button>
  {management&&<FeatureAccess key={studyId} studyGroupId={management.studyGroupId} researchProjectId={management.researchProjectId} onChanged={()=>refresh(x=>x+1)}/>}
  <p>两次访视沿用同一套设备和提取参数。请对照设备导出设置填写，归档时再核对实际文件。</p>
  {empty&&<Button type="button" onClick={()=>patch({variables:calibrationVariables()})}>填入合成校准参数</Button>}
  {!empty&&issue&&<p role="alert">{issue.message}</p>}
  {kinds.map(k=><details key={k}>
   <summary>{features[k].name} · {variables[k].conditions.deviceId||'设备待填写'}</summary>
   <p>{formats[k]}</p>
   <ParameterFields kind={k} item={variables[k]} update={(part,key,input)=>{
    const next=structuredClone(variables);
    next[k][part][key]=input;patch({variables:next});
   }}/>
  </details>)}
  {!issue&&<details><summary>核对提取选区与片段</summary><ParameterSummary variables={variables}/></details>}
 </fieldset>;
}
