import React from 'react';
import {analysisUrl} from '../../src/formal-analysis-session.js';
import FeatureSetup,{SetupReview} from './FeatureSetup.jsx';
import {getFeatureSetup,withFeatureSetup,analysisMessages,hasPair,rawFiles,rawNames,modalities,pairIssues,rawRequirement,setVisitPair,releaseAnalysisIssues} from '../../src/analysis-readiness.js';

export function AnalysisSetup({studyId,canConfigure=true,readOnly=false,visits,onChange,onBaseline,lockedCodes=[]}){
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
 return <fieldset className="ep-analysis"><legend>原件采集与分析</legend>
  {start?<p>统计基线 · {start.name}</p>:<>
   <p>未指定唯一基线，无法开展基线统计或原件配对。请在执行准备中指定基线后再送审表单。</p>
   {onBaseline&&unique&&!bases.length&&<label className="ep-label">指定统计基线<select aria-label="指定统计基线" value="" onChange={e=>onBaseline(e.target.value)}>
    <option value="">选择未绑定固定结局的访视</option>
    {visits.map(v=><option key={v.code} value={v.code} disabled={lockedCodes.includes(v.code)}>{v.name}</option>)}
   </select></label>}
  </>}
  {start?.allowRepeat&&<p role="alert">当前基线允许重复，请取消“允许重复”后再用于统计。</p>}
  {start&&unique&&<label className="ep-label">合成研究 · 三模态配对复测<select aria-label="合成研究 · 三模态配对复测" value={follow?.code??''} onChange={e=>onChange(setVisitPair(visits,e.target.value))}>
   <option value="">不配对，保留已选原件</option>
   {choices.map(v=><option key={v.code} value={v.code}>{v.name}</option>)}
  </select></label>}
  {start&&!choices.length&&<p>配对分析还需一次晚于基线的访视。</p>}
  {issues.map(code=><p role="alert" key={code}>{analysisMessages[code]}</p>)}
  {studyId&&hasPair(visits)&&!issues.length&&!canConfigure&&<SetupReview value={getFeatureSetup(visits)}/>}
  {studyId&&hasPair(visits)&&!issues.length&&canConfigure&&<FeatureSetup readOnly={readOnly} key={studyId} studyId={studyId} value={getFeatureSetup(visits)} onChange={value=>onChange(withFeatureSetup(visits,value))}/>}
  {hasPair(visits)&&<p>两次访视均须采齐三类原件。保存后，请在研究政策中确认合成研究用途和盲态条件。特征须另行审批。</p>}
  {hasPair(visits)&&(!start||!unique||!choices.includes(follow)||issues.length>0)&&<button type="button" onClick={()=>onChange(setVisitPair(visits,''))}>解除不完整配对，保留原件</button>}
  <details><summary>能提取哪些特征？采集前要核对什么？</summary>
   <ul><li>舌图可计算选区红色通道均值。两次应使用同一尺寸、色彩校准和选区。</li>
    <li>语音可计算稳态有声片段基频。请使用同一任务、单声道和一致的采样率、位深。</li>
    <li>EEG 可计算指定导联的频带功率。请固定采样率、导联、参考和静息条件，配套文件须一并上传。</li></ul>
   <p>原件归档和采集质控通过后，仍需核对提取参数与两次数据的可比性。结果仅作配对描述，不判定证候或疗效。</p>
  </details>
  <p>按访视勾选必采原件。缺少原件时不能完成访视。</p>
  {visits.map((v,i)=><div className="ep-actions" key={i}><strong>{v.name||'访视 '+(i+1)}</strong>
   {modalities.map(m=>{
    const r=rawFiles(v).find(f=>f.config.modality===m);
    return <label key={m} className="ep-checkbox"><input type="checkbox" aria-label={v.name+'必采'+rawNames[m]} checked={!!r?.required} disabled={!unique||!!r?.config.pairRole}
     onChange={e=>toggle(i,m,e.target.checked)}/>{rawNames[m]}</label>;
   })}
  </div>)}
 </fieldset>;
}

export function AnalysisStatus({protocol,sections,dirty,access,studyId}){
 const visits=protocol?.visitPlans??[];
 if(!hasPair(visits))return null;
 const setup=getFeatureSetup(visits);
 const issues=[...releaseAnalysisIssues(visits,sections),...(access?.assigned?.issues??[])];
 if(!setup&&['draft','pending_review','approved'].includes(protocol.status))issues.push('pair_setup');
 return <section className="ep-notice"><strong>原件配对 · {issues.length?'请核对配置':dirty?'用途变更待保存':'时点、必采原件和用途已匹配'}</strong>
  <p>{visits.filter(v=>rawFiles(v).some(r=>r.config.pairRole)).map(v=>v.name+'（'+rawFiles(v).map(r=>rawNames[r.config.modality]).join('、')+'）').join(' → ')}</p>
  {dirty&&issues.map(k=><p key={k}>{analysisMessages[k]}</p>)}
  {setup&&<SetupReview value={setup} names={access?.assigned}/>}
  {!setup&&access&&(!access.upload||!access.analyze)&&<p>当前账号缺少{[!access.upload&&'原件上传',!access.analyze&&'分析'].filter(Boolean).join('、')}权限，请在采集前确定有权归档并申请提取的成员。</p>}
  {!setup&&access?.otherReviewer===false&&<p role="alert">当前没有其他在用的租户管理员可审批本人提交的特征计划。请在采集前安排有权的研究成员归档，由你独立审批。</p>}
  <p>每人每次每类归档一份。完成同意核对、质量测量和访视后，由归档人申请提取，独立审批人批准并核对放行。</p>
  {protocol.status==='executing'&&access?.analyze&&<a href={analysisUrl(studyId)+'#feature-pairs'}>查看原件特征计划与审批</a>}
 </section>;
}
