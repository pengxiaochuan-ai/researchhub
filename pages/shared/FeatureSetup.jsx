import FeatureAssignment from './FeatureAssignment.jsx';
import React from 'react';
import {Button} from './Components.jsx';
import {ParameterFields,ParameterDetails,ParameterSummary} from './FeatureProposal.jsx';
import {blankVariables,calibrationVariables,checkParameters,kinds,features} from '../../src/feature-pairs.js';

export function SetupReview({value,names,parametersOnly=false}){
 if(!value?.variables)return null;
 const issue=checkParameters(value.variables);
 return <>
  {!parametersOnly&&<p>归档与申请　{names?.collector||'待核对'}　　独立审批与放行　{names?.reviewer||'待核对'}</p>}
  {issue&&<p role="alert">{issue.message}</p>}
  <details>
   <summary>查看设备与提取参数</summary>
   {!issue&&<ParameterSummary variables={value.variables}/>}
   <ParameterDetails variables={value.variables}/>
  </details>
 </>;
}

const formats={
 tongue:'请使用同一颜色校准的 8 位 RGB PNG，核对图像尺寸和选区。系统提取选区内像素的平均红色分量，无需手填色值。',
 audio:'使用单声道 PCM WAV（16 或 24 位），核对采样率和有声片段。',
 eeg:'使用单段 EEGLAB SET（MAT v5，含 µV 单位和导联名），外置数据须附 FDT。请核对导联、参考和静息频段。'
};
export default function FeatureSetup({studyId,value,onChange,readOnly=false}){
 const setup=value??{collectorId:'',reviewerId:'',variables:blankVariables()};
 const {variables}=setup;
 const issue=checkParameters(variables);
 const empty=kinds.every(k=>Object.keys(variables[k].conditions).length===1&&!Object.keys(variables[k].selection).length);
 const patch=next=>onChange({...setup,...next});
 return <fieldset className="ep-feature-setup" id="prep-personnel" tabIndex={-1}>
  <legend>采集分工与独立审批</legend>
  <FeatureAssignment studyId={studyId} setup={setup} readOnly={readOnly} patch={patch}/>
  {readOnly?<SetupReview value={value} parametersOnly/>:<>
  <p>{issue?'提取参数待核对':'三项提取参数已匹配'} · 两次访视使用同一套设备与参数。</p>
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
  </>}
 </fieldset>;
}
