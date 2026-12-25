import React,{useState} from 'react';
import {Button} from './Components.jsx';
import {actionLabels,featureActions,featureFields,features,issueLabels,kinds,pairLabels,reasonActions,stateLabels} from '../../src/feature-pairs.js';
import {ParameterSummary} from './FeatureProposal.jsx';

const subjectCode=(view,plan,i)=>plan.subjectCodes?.[i-1]||view.subjects.find(s=>s.id===plan.definition.subjectIds[i-1])?.code||'名册第 '+i+' 人';
const visitName=(view,code)=>view.visits.find(v=>v.code===code)?.name||code;
const subjectTitle=(view,d)=>d.subjectIds.length+' 名受试者 · '+d.visits.map(code=>visitName(view,code)).join(' → ');
const decimals=new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:10,useGrouping:false});
function Scroll({label,children}){
 return <div className="fa-table-scroll" tabIndex={0} role="region" aria-label={label}>
  <table aria-label={label}>{children}</table>
 </div>;
}
function Settings({variables}){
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

function Failure({entry}){
 const message=issueLabels[entry.reason];
 return <>{pairLabels[entry.status]||'未通过'}{message?'（'+message+'）':''}</>;
}
function Inventory({plan,view}){
 const {inventory,definition}=plan;
 const failures=inventory.filter(i=>i.receipt?.state==='failed').length;
 const incomparable=inventory.filter(i=>i.receipt?.state==='incomparable').length;
 const measured=inventory.filter(i=>i.receipt?.state==='measured').length;
 return <details className="fp-inventory" open={['submitted','extracted'].includes(plan.status)&&!plan.own}>
  <summary>核对原件与提取记录 · {inventory.length} 件{measured+failures+incomparable>0&&'，已测 '+measured+' 件，失败 '+failures+' 件，不可比 '+incomparable+' 件'}</summary>
  <p className="ep-helper">请对照采集记录核实设备、任务与预处理信息。文件参数无法自动确认这些条件。</p>
  <Scroll label="逐件提取记录">
   <thead><tr><th>受试者与访视</th><th>原件与采集条件</th><th>特征结果</th></tr></thead>
   <tbody>{inventory.map(item=>{
    const {acquisition:a,receipt:r,modality:k}=item;
    return <tr key={item.registrationId}>
     <th scope="row">{subjectCode(view,plan,item.row)} · {visitName(view,item.code)}</th>
     <td>{features[k].name}
      {a?.width&&a?.height?' · '+a.width+' × '+a.height+' 像素':''}
      {a?.sampleRateHz?' · '+a.sampleRateHz+' Hz':''}{a?.samples&&k!=='tongue'?' · '+a.samples+' 个采样值':''}
      {k==='eeg'&&a?.epochCount?' · '+a.epochCount+' 段':''}
      {k==='eeg'&&a?.samplesPerEpoch?' · 每段 '+a.samplesPerEpoch+' 个采样点':''}
      {a?.bitsPerSample?' · '+a.bitsPerSample+' 位':''}{a?.channels?' · '+a.channels+' 通道':''}
      {item.qualityStatus==='alert'&&<p className="ep-field-error">质控异常，不纳入计算。</p>}
      <details><summary>原件依据</summary><p>登记编号　{item.registrationId}</p><p>文件摘要　{item.sha256}</p></details>
     </td>
     <td>{!r?'待提取':r.state==='measured'?<span title={String(r.value)}>{decimals.format(r.value)} {r.unit}</span>:<Failure entry={{status:r.state,reason:r.reason}}/>}</td>
    </tr>;
   })}</tbody>
  </Scroll>
 </details>;
}
function Comparison({plan,view}){
 const {projection:{results,complete,counts}}=plan;
 return <div className="fp-comparison">
  <h4>配对结果</h4>
  <p>名册 {results.length} 人，三项均完整 {complete} 人。各项分别统计同一人两次访视的有效配对。</p>
  <ul className="fp-counts">{kinds.map(k=>{
   const countsByState=counts[k];
   return <li key={k}>
    <strong>{features[k].name} · 有效 {countsByState.paired} 人</strong>
    {Object.keys(pairLabels).filter(s=>s!=='paired'&&countsByState[s]>0).map(s=>
     <div key={s}>{pairLabels[s]} {countsByState[s]} 人</div>)}
   </li>;
  })}</ul>
  <p>变化量按复查减首次计算。缺访、缺原件、提取失败或条件不可比时，保留原因，不计入该项有效人数。</p>
  {kinds.map(k=><details key={k}>
   <summary>{features[k].name} · {features[k].metric}（{features[k].unit}）逐人明细</summary>
   <Scroll label={features[k].name+'逐人明细'}>
    <thead><tr><th>受试者</th><th>首次</th><th>复查</th><th>变化量</th></tr></thead>
    <tbody>{results.map(row=>{
     const cell=row[k];
     return <tr key={row.row}>
      <th scope="row">{subjectCode(view,plan,row.row)}</th>
      {cell.status==='paired'?['baseline','followUp','difference'].map(item=>
       <td key={item} title={String(cell[item])}>{decimals.format(cell[item])}</td>):
       <><td><Failure entry={cell.baseline}/></td><td><Failure entry={cell.followUp}/></td><td>不纳入</td></>}
     </tr>;
    })}</tbody>
   </Scroll>
  </details>)}
 </div>;
}

export default function FeaturePlan({plan,view,blocked,request,onChange,reason,selected,onSelect}){
 const [issue,setIssue]=useState('');
 const {status,definition}=plan,actions=featureActions(plan);
 const needsReason=actions.some(action=>reasonActions.includes(action));
 const stale=['stale','revoked','rejected'].includes(status);
 function act(action){
  if(needsReason&&!reason.trim()){setIssue('请先填写本次审核或放行理由。');return;}
  request({action,planId:plan.id,version:plan.version,...needsReason&&{reason:reason.trim()}},plan);
 }
 return <details open={selected} className="fp-plan" onToggle={e=>onSelect(e.currentTarget.open)}>
  <summary>{plan.own?'我的计划':'研究计划'} · {stateLabels[status]} · {subjectTitle(view,definition)}</summary>
  <p><strong>申请理由</strong>　{plan.reason}</p>
  {plan.decisions?.length>0&&<details><summary>操作记录 · 第 {plan.version} 版</summary><ol>{plan.decisions.map((d,i)=>
   <li key={i}>{actionLabels[d.action]}　{d.at&&new Date(d.at).toLocaleString('zh-CN')}　{d.reason}</li>)}</ol></details>}
  {stale?<p>这份计划已停止使用，请核对当前原件与审批记录。</p>:<>
   <p>受试者　{definition.subjectIds.map((_,i)=>subjectCode(view,plan,i+1)).join('、')}</p>
   <ParameterSummary variables={definition.variables}/>
   <Settings variables={definition.variables}/>
   <Inventory view={view} plan={plan}/>
   {status==='paired'&&plan.projection&&<Comparison plan={plan} view={view}/>}
  </>}
  {needsReason&&<label className="ep-label">审核理由
   <textarea maxLength={500} disabled={blocked} value={reason} onChange={e=>{setIssue('');onChange(e.target.value);}}/>
  </label>}
  {issue&&<p role="alert" className="ep-error">{issue}</p>}
  {actions.length>0&&<div className="ep-actions">{actions.map(action=>
   <Button key={action} primary={!['revoke','reject'].includes(action)} danger={['revoke','reject'].includes(action)}
    disabled={blocked} onClick={()=>act(action)}>{actionLabels[action]}</Button>)}</div>}
 </details>;
}
