import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import FeaturePlan from './FeaturePlan.jsx';
import {FeatureProposal,initialProposal,ParameterSummary} from './FeatureProposal.jsx';
import useFeaturePairs from './useFeaturePairs.js';
import {actionLabels,featureActions,checkProposal} from '../../src/feature-pairs.js';
import './feature-pairs.css';

const impact={
 submit:'固定所选访视、受试者和三种原件的计算参数，提交独立审批。',
 approve:'批准当前选区、采样条件与逐件原件，申请人可据此提取特征。',
 reject:'退回后，本计划不能继续提取或放行。修改后需重新提交。',
 extract:'只按获批选区和片段提取。提取失败的原件保留原因，不能进入有效配对。',
 release:'放行本批原件和特征记录，申请人可按同一人跨访视配对。失败项不会作为有效结果。',
 pair:'按当前放行记录计算复查减首次的差值，分项列出缺失或不可比原因。',
 revoke:'撤销后，本次批准和依赖它的提取、放行及配对结果不再可用。'
};
export default function FeaturePairs({studyId,accountId,enabled,onDirty}){
 const scope={studyId,accountId},session=useFeaturePairs(scope,enabled);
 const {view,pending,busy,completed}=session;
 const [expanded,setExpanded]=useState(!!pending||globalThis.location?.hash==='#feature-pairs'),[selected,setSelected]=useState(''),[draft,setDraft]=useState(null);
 const [reasons,setReasons]=useState({}),[confirm,setConfirm]=useState(null);
 const host=useRef(null),loaded=useRef(false);
 useEffect(()=>{
  if(enabled&&globalThis.location?.hash==='#feature-pairs')host.current?.scrollIntoView({block:'start'});
 },[enabled]);
 const blocked=!enabled||busy||!!pending;
 const dirty=draft?.dirty||!!pending||Object.values(reasons).some(Boolean);
 useEffect(()=>{onDirty('featurePairs',dirty);return()=>onDirty('featurePairs',false);},[dirty,onDirty]);
 useEffect(()=>{setReasons({});setDraft(null);setConfirm(null);},[session.revision]);
 useEffect(()=>{
  if(!view)return;
  // A reason entered for a previous version must not be reused for a later decision.
  setReasons(old=>{
   const keys=Object.keys(old);
   if(!keys.length)return old;
   const current=new Set(view.plans.map(p=>p.id+'-'+p.version));
   return keys.every(k=>current.has(k))?old:Object.fromEntries(Object.entries(old).filter(([k])=>current.has(k)));
  });
 },[view]);
 useEffect(()=>{
  if(!completed)return;
  setSelected(completed.planId);
  if(completed.action==='submit')setDraft(null);
  setReasons(old=>Object.fromEntries(Object.entries(old).filter(([k])=>k!==completed.planId+'-'+(completed.version-1))));
  host.current?.scrollIntoView({block:'start'});
 },[completed]);
 useEffect(()=>{
  if(!expanded||!enabled){loaded.current=false;return;}
  if(!loaded.current){loaded.current=true;void session.read();}
  const refresh=()=>{if(document.visibilityState==='visible')void session.read();};
  const timer=setInterval(refresh,30000);
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('focus',refresh);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('focus',refresh);};
 },[expanded,enabled]);
 const currentAction=confirm?.body.action;
 const canConfirm=!busy&&enabled&&(pending?confirm?.body===session.retry:currentAction==='submit'?
   view?.canSubmit&&confirm.body.protocolVersionId===view.protocolVersionId&&!checkProposal(confirm.body.definition,view):
   view?.plans.some(p=>p.id===confirm?.body.planId&&p.version===confirm.body.version&&featureActions(p).includes(currentAction)));
 useEffect(()=>{
  if(currentAction==='release'&&!busy&&view&&!canConfirm)setConfirm(null);
 },[currentAction,busy,view,canConfirm]);
 function request(body,plan){
  if(blocked&&body!==session.retry)return;
  setConfirm({body,plan,trigger:document.activeElement});
 }
 const latest=confirm?.body.definition??confirm?.plan?.definition;
 const currentDraft=draft&&draft.protocolVersionId===view?.protocolVersionId;
 return <details id="feature-pairs" className="fa-create fp-workspace" ref={host} open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
  <summary>原件特征与跨访视配对</summary>
  {expanded&&<>
   <p>合成研究 · 舌图选区、语音基频和脑电频带功率。按同一受试者核对两次访视。</p>
   {session.notice&&<p className="ep-notice" role="status">{session.notice}</p>}
   {session.error&&<p className="ep-error" role="alert">{session.error}</p>}
   {busy&&<p role="status">{pending?'正在核对“'+actionLabels[pending.action]+'”的执行结果，请勿重复操作。':'正在核对原件与授权…'}</p>}
   <div className="ep-actions">
    <Button disabled={!enabled||busy} onClick={()=>void session.read()}>{pending?'核对上次操作结果':'刷新特征计划'}</Button>
    {pending&&session.retry&&<Button disabled={!enabled||busy} onClick={()=>request(session.retry,view?.plans.find(p=>p.id===pending.planId))}>按原操作重试</Button>}
   </div>
   {view&&enabled&&<>
    {!view.plans.length&&<p>当前没有已提交的特征计划。</p>}
    {view.featureAssignment==='blocked'&&<p role="alert">方案中的归档或审批安排已不可用，请联系研究负责人核对当前人员和权限。</p>}
    {view.featureAssignment==='reviewer'&&<p>你负责本方案的独立审批与放行。请在归档人提交后核对申请。</p>}
    {view.featureAssignment==='other'&&<p>本方案已指定其他成员负责原件特征申请和独立审批。</p>}
    {!view.canSubmit&&!view.plans.length&&(!view.featureAssignment||view.featureAssignment==='collector')&&<p>{view.visits.length<2?'请由方案负责人配置两次可用于分析的访视。':
     (view.fixedPair?view.visits.map(v=>v.name).join(' → ')+'　':'')+'请由同一人归档同一受试者两次访视的同类原件，完成质控和访视后再申请。审核人可在申请提交后核对计划。'}</p>}
    {view.plans.map(p=>{
     const key=p.id+'-'+p.version;
     return <FeaturePlan key={key} plan={p} view={view} blocked={blocked} request={request}
      selected={selected===p.id} onSelect={open=>setSelected(old=>open?p.id:old===p.id?'':old)}
      reason={reasons[key]??''} onChange={value=>setReasons(old=>({...old,[key]:value}))}/>;
    })}
    {!pending&&view.canSubmit&&(view.visits.length<2?<p>请先核对执行方案中是否有两次可用于分析的访视。</p>:
     !view.subjects.length?<p>暂无可选受试者，请先核对本人的访视原件。</p>:
      currentDraft?<FeatureProposal view={view} onChange={setDraft} draft={draft} blocked={blocked} request={request}/>:
      <Button disabled={blocked} onClick={()=>setDraft(initialProposal(view))}>新建特征计划</Button>)}
   </>}
   {confirm&&<ConfirmDialog title={'确认'+actionLabels[currentAction]} confirmLabel={pending?'确认按原操作重试':actionLabels[currentAction]}
    danger={['revoke','reject'].includes(currentAction)} confirmDisabled={!canConfirm} returnFocus={confirm.trigger} fallbackFocus={host.current}
    onCancel={()=>setConfirm(null)} onConfirm={()=>{if(canConfirm){setConfirm(null);void session.send(confirm.body);}}}>
    <p>{impact[currentAction]}</p>
    {pending&&<p>上次操作可能仍在处理，将使用原请求核对同一次操作。</p>}
    {latest&&<p>{latest.subjectIds.length} 名受试者 · {latest.visits.map(code=>view?.visits.find(v=>v.code===code)?.name||code).join(' → ')}</p>}
    {currentAction==='submit'&&<ParameterSummary variables={latest.variables}/>}
    {confirm.plan&&<p>第 {confirm.plan.version} 版 · {confirm.plan.inventory.length} 件原件 · {confirm.plan.reason}</p>}
    {confirm.body.reason&&<p>本次理由　{confirm.body.reason}</p>}
    {!canConfirm&&!busy&&<p role="alert">当前审批或授权已变化，请取消并重新核对。</p>}
   </ConfirmDialog>}
  </>}
 </details>;
}
