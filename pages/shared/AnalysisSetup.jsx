import {PrepJump} from './PreparationFill.jsx';
import {Button} from './Components.jsx';
import React from 'react';
import {analysisUrl} from '../../src/formal-analysis-session.js';
import FeatureSetup,{SetupReview} from './FeatureSetup.jsx';
import {getFeatureSetup,withFeatureSetup,analysisMessages,hasPair,rawFiles,rawNames,modalities,pairIssues,rawRequirement,setVisitPair,releaseAnalysisIssues} from '../../src/analysis-readiness.js';

export function AnalysisSetup({studyId,separateSetup=false,canConfigure=true,readOnly=false,visits,onChange,onBaseline,lockedCodes=[]}){
 const bases=visits.filter(v=>v.code==='BASELINE');
 const start=bases.length===1?bases[0]:null;
 const follow=visits.find(v=>rawFiles(v).some(r=>r.config.pairRole==='followup'));
 const issues=pairIssues(visits);
 const unique=visits.every(v=>v.code)&&new Set(visits.map(v=>v.code)).size===visits.length;
 const choices=visits.filter(v=>v.sequence>start?.sequence);
 function toggle(index,modality,checked){
  onChange(visits.map((v,i)=>{
   if(i!==index)return v;
   const existing=rawFiles(v).find(r=>r.config.modality===modality);
   if(checked)return {...v,requirements:existing?v.requirements.map(r=>r===existing?{...r,required:true}:r):[...v.requirements,rawRequirement(modality)]};
   return {...v,requirements:v.requirements.filter(r=>r!==existing)};
  }));
 }
 const [expanded,setExpanded]=React.useState(null);
 const paired=hasPair(visits);
 const fixed=readOnly||!canConfigure;
 const selected=visits.filter(v=>rawFiles(v).length);
 const eligible=visits.filter(v=>!lockedCodes.includes(v.code));
 const rawRows=visits.map((v,i)=>{
  const files=rawFiles(v),name=v.name?.trim()||'访视 '+(i+1);
  if(fixed&&paired&&!issues.length&&(v===start||v===follow))return null;
  if(fixed||files.some(r=>r.config.pairRole)){
   if(!files.length)return null;
   return <p key={i}><strong>{name}</strong> · {['必采','选采'].map((kind,index)=>{
    const names=files.filter(r=>Boolean(r.required)===(index===0)).map(r=>rawNames[r.config.modality]||r.name);
    return names.length?kind+' '+names.join('、'):null;
   }).filter(Boolean).join(' · ')}</p>;
  }
  return <div className="ep-actions" key={i}><strong>{name}</strong>
   {modalities.map(m=>{
    const r=files.find(f=>f.config.modality===m);
    return <label key={m} className="ep-checkbox"><input type="checkbox" aria-label={name+'必采'+rawNames[m]} checked={!!r?.required}
     onChange={e=>toggle(i,m,e.target.checked)}/>{rawNames[m]}</label>;
   })}
  </div>;
 });
 const checks=<>
  {issues.map(code=><p role="alert" key={code}>{analysisMessages[code]}</p>)}
  {!separateSetup&&studyId&&paired&&!issues.length&&(!canConfigure?<SetupReview value={getFeatureSetup(visits)}/>:
    <FeatureSetup readOnly={fixed} key={studyId} studyId={studyId} value={getFeatureSetup(visits)} onChange={value=>onChange(withFeatureSetup(visits,value))}/>)}
 </>;
 if(fixed){
  if(!selected.length&&!paired)return null;
  return <section className="ep-analysis" aria-label="原件采集">
   <strong>{paired?'原件采集与配对':'原件采集'}</strong>
   {paired&&start&&follow&&!issues.length&&<p>{start.name} → {follow.name} · 两次均必采舌图、语音和 EEG（合成研究）</p>}
   {rawRows}{checks}
  </section>;
 }
 // S11 edits rows by index. A handoff instead persists them by visit code and
 // must never merge two different rows under the same key.
 if(!onBaseline&&!unique)return <p role="alert">请先在执行准备中核对访视标识，再安排原件采集。</p>;
 return <div className="ep-analysis">
  {onBaseline&&!start&&<>
   {unique&&eligible.length?<label className="ep-label">指定统计基线<select aria-label="指定统计基线" value="" onChange={e=>onBaseline(e.target.value)}>
    <option value="">请选择作为比较起点的访视</option>
    {eligible.map(v=><option key={v.code} value={v.code}>{v.name||v.code}</option>)}
   </select></label>:<p role="alert">{!unique?'请填写不重复的访视标识，再指定统计基线。':'已绑定固定结局的访视不能改为基线。请先核对结局。'}</p>}
  </>}
  {start&&onBaseline&&<p>统计基线 · {start.name||start.code}</p>}
  {start?.allowRepeat&&<p role="alert">请取消基线访视的“允许重复”，再用于统计。</p>}
  <details open={expanded??(!!selected.length||paired)} onToggle={e=>setExpanded(e.currentTarget.open)}>
   <summary>舌图、语音与 EEG 采集{selected.length?' · 已选 '+selected.length+' 次访视':'（可选）'}</summary>
   {start&&unique&&choices.length>0&&<label className="ep-label">合成研究 · 三模态配对复测<select aria-label="合成研究 · 三模态配对复测" value={follow?.code??''} onChange={e=>onChange(setVisitPair(visits,e.target.value))}>
    <option value="">不配对，保留已选原件</option>
    {choices.map(v=><option key={v.code} value={v.code}>{v.name||v.code}</option>)}
   </select></label>}
   {!onBaseline&&!start&&<p>需要配对时，请先在执行准备中指定基线。</p>}
   {paired?<p>配对的两次访视须采齐三类原件。取消配对后可调整。</p>:<p>勾选后为必采，缺少原件时不能完成访视。</p>}
   {separateSetup&&paired&&!issues.length&&<PrepJump target="personnel">安排采集与审批</PrepJump>}
   {rawRows}
   {paired&&(!start||!unique||!choices.includes(follow)||issues.length>0)&&<Button onClick={()=>onChange(setVisitPair(visits,''))}>解除不完整配对，保留原件</Button>}
   {checks}
   {paired&&<p>请核对合成研究用途和盲态条件。提取须独立审批，配对结果仅用于描述变化，不判定证候或疗效。</p>}
  </details>
 </div>;
}

export function AnalysisStatus({personnelLink=false,protocol,sections,dirty,access,studyId}){
 const visits=protocol?.visitPlans??[];
 if(!hasPair(visits))return null;
 const setup=getFeatureSetup(visits);
 const issues=[...releaseAnalysisIssues(visits,sections),...(access?.assigned?.issues??[])];
 if(!setup&&['draft','pending_review','approved'].includes(protocol.status))issues.push('pair_setup');
 return <section className="ep-notice"><strong>原件配对 · {issues.length?'请核对配置':dirty?'用途变更待保存':'时点、必采原件和用途已匹配'}</strong>
  <p>{visits.filter(v=>rawFiles(v).some(r=>r.config.pairRole)).map(v=>v.name+'（'+rawFiles(v).map(r=>rawNames[r.config.modality]).join('、')+'）').join(' → ')}</p>
  {dirty&&issues.map(k=><p key={k}>{analysisMessages[k]}</p>)}
  {personnelLink?<PrepJump target="personnel">核对采集分工与参数</PrepJump>:setup&&<SetupReview value={setup} names={access?.assigned}/>}
  {!personnelLink&&!setup&&access&&(!access.upload||!access.analyze)&&<p>当前账号缺少{[!access.upload&&'原件上传',!access.analyze&&'分析'].filter(Boolean).join('、')}权限，请在采集前确定有权归档并申请提取的成员。</p>}
  {!personnelLink&&!setup&&access?.otherReviewer===false&&<p role="alert">当前没有其他在用的租户管理员可审批本人提交的特征计划。请在采集前安排有权的研究成员归档，由你独立审批。</p>}
  <p>每人每次每类归档一份。完成同意核对、质量测量和访视后，由归档人申请提取，独立审批人批准并核对放行。</p>
  {studyId&&protocol.status==='executing'&&access?.analyze&&<a href={analysisUrl(studyId)+'#feature-pairs'}>查看配对分析</a>}
 </section>;
}
