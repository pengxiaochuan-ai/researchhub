import {AnalysisStatus} from './AnalysisSetup.jsx';
import {watchPreparation} from '../../src/watch-preparation.js';
import {studyDataHref} from '../../src/study-data-navigation.js';
import {createReleaseWorkflowSession} from '../../src/release-workflow-session.js';
import React,{useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import ExecutionPolicyPanel from './ExecutionPolicyPanel.jsx';
import ExecutionMigration from './ExecutionMigration.jsx';
import {createResearchProjectsClient} from '../../src/research-projects-session.js';
import {makeFormalMutation} from '../../src/formal-preparation-session.js';
import {readReleaseReceipt} from '../../src/protocol-release-recovery.js';
import {policySectionsForEdit} from '../../src/execution-policy-session.js';
import {releaseAction,releaseBody,policyIssueLabel,validReleasePending,protocolStatusLabel,policySaveNotice,visibleReleaseIssues} from '../../src/execution-release-session.js';
import {getPlatformUser} from '../../src/platform-user.js';
const labels={approveActivate:'批准并启用',submit:'提交审核',approve:'批准方案',activate:'启用方案',check:'检查启动条件',return:'退回修改'};
export default function ExecutionRelease({studyId,personnelLink=false,protocolId,protocolRevision,onChanged=()=>{},onDirtyChange=()=>{},blocked:editorBlocked=false}){
 const [view,setView]=useState(null),[sections,setSections]=useState(null),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[unknown,setUnknown]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[verified,setVerified]=useState(false),[confirm,setConfirm]=useState(null),[reason,setReason]=useState(''),[migrationDirty,setMigrationDirty]=useState(false),[retryAllowed,setRetryAllowed]=useState(false);
 // The editor can save a new revision without changing the protocol id.
 // Keep local policy edits mounted, but never check or submit a stale view.
 const checkedRevision=useRef(null);
 const staleRevision=Boolean(protocolRevision&&view&&view.protocol.revision!==protocolRevision);
 const blocked=editorBlocked||staleRevision;
 const [slowStage,setSlowStage]=useState(null);
 const [flowRecord,setFlowRecord]=useState(null),[flowStage,setFlowStage]=useState(null),[flowBusy,setFlowBusy]=useState(false),[flowRetry,setFlowRetry]=useState(false);
 const autoProbe=useRef(null),workflow=useRef(null),workflowClient=useRef(null),flowToken=useRef(null),actorVersion=useRef(null),editEpoch=useRef(0),scopeRef=useRef(null),writeAllowedRef=useRef(null),confirmCurrent=useRef(null);scopeRef.current=()=>{const u=getPlatformUser();return{accountId:u.id,authVersion:u.authVersion,studyId,protocolId,url:location.pathname+location.search};};
 const seq=useRef(0),actor=useRef(null),read=useRef(null),permissionQueued=useRef(false),forceQueued=useRef(false),refreshCommitted=useRef(false),confirmedReceipt=useRef(null),writing=useRef(null),state=useRef(null),policyBase=useRef(null),reasonRef=useRef(''),edited=useRef(false),restored=useRef(false),client=useRef(null),mutation=useRef(null),host=useRef(null),changed=useRef(onChanged);changed.current=onChanged;
 const root='/research-studies/'+encodeURIComponent(studyId)+'/protocols/'+encodeURIComponent(protocolId),storageKey=id=>'rh-release-pending:'+id+':'+studyId+':'+protocolId;
 function confirmationIdentity(){const current=scopeRef.current();const u=getPlatformUser();return u.authenticated===true&&current.accountId===actor.current&&current.authVersion===actorVersion.current?JSON.stringify([current.accountId,current.authVersion,current.studyId,current.protocolId,current.url]):null;}
 function openConfirm(value){confirmCurrent.current=value;setConfirm(value);}
 function closeConfirm(){confirmCurrent.current=null;setConfirm(null);}
 function forgetMigration(){if(actor.current)try{sessionStorage.removeItem('rh-migration-pending:'+actor.current+':'+studyId+':'+protocolId);}catch{}}
 function forget(){setRetryAllowed(false);if(mutation.current?.pending())mutation.current.clear();else if(actor.current)try{sessionStorage.removeItem(storageKey(actor.current));}catch{}setUnknown(false);}
 if(!client.current){client.current=createResearchProjectsClient({onAccessLost:e=>{closeConfirm();workflow.current?.setContext(null);workflowClient.current?.invalidate();flowToken.current=null;setFlowRecord(null);setFlowBusy(false);setFlowStage(null);seq.current++;forgetMigration();forget();actor.current=null;read.current=null;writing.current=null;state.current=null;policyBase.current=null;edited.current=false;reasonRef.current='';setReason('');setView(null);setSections(null);setDirty(false);setVerified(false);setBusy(false);setNotice('');setError(e.message);if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));}});mutation.current=makeFormalMutation(client.current.request,()=>crypto.randomUUID(),pending=>{if(!actor.current)throw Error('登录状态无法核对，请重试。');try{if(pending)sessionStorage.setItem(storageKey(actor.current),JSON.stringify(pending));else sessionStorage.removeItem(storageKey(actor.current));}catch{if(pending)throw Error('无法保留本次请求，请检查浏览器存储。');}});}
 writeAllowedRef.current=()=>!blocked&&!edited.current&&!reasonRef.current.trim()&&!migrationDirty&&!mutation.current.pending();
 if(!workflow.current){workflowClient.current=createResearchProjectsClient();workflow.current=createReleaseWorkflowSession({mayWrite:()=>writeAllowedRef.current(),scope:()=>scopeRef.current(),request:(...args)=>workflowClient.current.request(...args),onStage:stage=>{setFlowStage(stage);setFlowRecord(workflow.current?.checkpoint()??null);}});}
 function bindWorkflow(){workflow.current.setContext({accountId:actor.current,authVersion:actorVersion.current,studyId,protocolId,url:location.pathname+location.search});setFlowRecord(workflow.current.checkpoint());}
 function apply(result,force=false){if(state.current?.protocol?.status!==result.protocol?.status||state.current?.protocol?.revision!==result.protocol?.revision)setNotice('');state.current=result;setView(result);if(!result.capabilities?.canManageRelease){closeConfirm();workflow.current.setContext(null);setFlowRecord(null);flowToken.current=null;writing.current=null;setBusy(false);setFlowBusy(false);forgetMigration();forget();edited.current=false;reasonRef.current='';setReason('');setDirty(false);force=true;}if(force||!edited.current){policyBase.current=result.policy;const v=policySectionsForEdit(result.policy);setSections(v);edited.current=false;setDirty(false);}else if((policyBase.current?.id??null)!==(result.policy?.id??null))setNotice('政策已有更新；当前输入和原保存基准已保留。');setVerified(true);}
 async function refresh(force=false,quiet=false){if(!actor.current||writing.current||flowToken.current)return;if(read.current){if(force)forceQueued.current=true;return;}const token=++seq.current,reader=Symbol('read'),id=actor.current,version=actorVersion.current,inputEpoch=editEpoch.current;read.current=reader;if(!quiet)setBusy(true);try{const result=await client.current.request(root+'/release');if(token!==seq.current||id!==actor.current)return;const user=result.viewer;if(!user)throw Error('无法确认方案对应的登录身份。');if(user.accountId!==id||user.authVersion!==version){closeConfirm();workflow.current.setContext(null);workflowClient.current.invalidate();flowToken.current=null;setFlowRecord(null);setFlowBusy(false);forgetMigration();forget();seq.current++;client.current.invalidate();actor.current=null;state.current=null;setView(null);setSections(null);setDirty(false);edited.current=false;setVerified(false);setNotice('');setError('登录状态已变化，请重新核对权限。');window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));return;}if(result.capabilities?.canManageRelease)bindWorkflow();apply(result,(force||refreshCommitted.current)&&inputEpoch===editEpoch.current);if(refreshCommitted.current&&confirmedReceipt.current){setNotice(confirmedReceipt.current.action==='policy'?policySaveNotice(confirmedReceipt.current.result,result):'已重新核对当前方案状态。');confirmedReceipt.current=null;}refreshCommitted.current=false;if(!restored.current){restored.current=true;let pending;try{pending=JSON.parse(sessionStorage.getItem(storageKey(id))||'null');}catch{}if(pending&&result.capabilities?.canManageRelease&&validReleasePending(pending,root)){mutation.current.restore(pending);setUnknown(true);setError('上次操作结果尚未确认，请核对结果。');if(pending.path===root+'/policy'){const incoming=policySectionsForEdit({sections:pending.body.sections});setSections(incoming);edited.current=true;setDirty(true);}}else if(pending)try{sessionStorage.removeItem(storageKey(id));}catch{}}setError(old=>['暂时无法核对方案状态，请检查连接后重试。','操作已完成，但当前状态无法核对；请检查连接后重试。'].includes(old)?'':old);}catch(e){if(token===seq.current){setVerified(false);setError('暂时无法核对方案状态，请检查连接后重试。');}}finally{if(read.current===reader){read.current=null;if(token===seq.current&&(forceQueued.current||permissionQueued.current)){const force=forceQueued.current;forceQueued.current=false;permissionQueued.current=false;void refresh(force,!force);}}if(token===seq.current&&!quiet)setBusy(false);}}
 useEffect(()=>{
  const recheck=e=>{if(e.detail?.studyId!==studyId)return;if(read.current)permissionQueued.current=true;else void refresh(false,true);};
  window.addEventListener('qiyan:feature-authorization',recheck);
  return ()=>window.removeEventListener('qiyan:feature-authorization',recheck);
 },[studyId,protocolId]);
 useEffect(()=>{const identity=e=>{const u=e.detail??getPlatformUser(),next=u.authenticated&&u.id?u.id:null,version=Number.isSafeInteger(u.authVersion)&&u.authVersion>=0?u.authVersion:null;if(next===actor.current&&version===actorVersion.current)return;closeConfirm();workflow.current.setContext(null);workflowClient.current.invalidate();flowToken.current=null;setFlowRecord(null);setFlowBusy(false);setFlowStage(null);seq.current++;forgetMigration();forget();client.current.invalidate();actor.current=next;actorVersion.current=version;autoProbe.current=null;setNotice('');setFlowRetry(false);read.current=null;forceQueued.current=false;refreshCommitted.current=false;confirmedReceipt.current=null;writing.current=null;state.current=null;policyBase.current=null;restored.current=false;edited.current=false;reasonRef.current='';setReason('');setView(null);setSections(null);setDirty(false);setBusy(false);setVerified(false);setError(next?'':'请登录后继续。');if(next&&version!==null)void refresh(true);};window.addEventListener('qiyan:user-change',identity);identity({detail:getPlatformUser()});const unload=e=>{if(edited.current||reasonRef.current.trim()||writing.current||mutation.current.pending()||workflow.current.pending()){e.preventDefault();e.returnValue='';}};const stop=watchPreparation(()=>void refresh(false,true),()=>{autoProbe.current=null;});window.addEventListener('beforeunload',unload);return()=>{closeConfirm();workflow.current.invalidate();workflowClient.current.invalidate();flowToken.current=null;seq.current++;actor.current=null;read.current=null;forceQueued.current=false;refreshCommitted.current=false;writing.current=null;client.current.invalidate();stop();window.removeEventListener('qiyan:user-change',identity);window.removeEventListener('beforeunload',unload);};},[studyId,protocolId,location.pathname,location.search]);
 function change(next){editEpoch.current++;setSections(next);edited.current=JSON.stringify(next)!==JSON.stringify(policySectionsForEdit(policyBase.current));setDirty(edited.current);setNotice('');}
 async function command(action,body,retry=false,explicitRetry=false){
  if(writing.current||flowToken.current||workflow.current.checkpoint()||!verified||!state.current?.capabilities?.canManageRelease)return;
  const id=actor.current,token=++seq.current,write=Symbol('write'),inputEpoch=editEpoch.current;writing.current=write;setBusy(true);setNotice('');setError('');setRetryAllowed(false);let committed=false;
  try{
   let result;
   if(retry&&!explicitRetry){
    const recovered=await readReleaseReceipt(client.current.request,root,mutation.current.pending());
    if(token!==seq.current||id!==actor.current)return;
    if(!recovered.found){setUnknown(true);setRetryAllowed(true);setError('暂未查到原操作结果，可再次核对或明确重新提交原操作。');return;}
    result=recovered.result;mutation.current.clear();
   }else result=retry?await mutation.current.retry():await mutation.current.submit(root+'/'+action,action==='policy'?'PUT':'POST',body);
   if(token!==seq.current||id!==actor.current)return;
   setUnknown(false);committed=true;confirmedReceipt.current={action,result};
   const latest=await client.current.request(root+'/release');if(token!==seq.current||id!==actor.current)return;
   apply(latest,inputEpoch===editEpoch.current);confirmedReceipt.current=null;
   setNotice(action==='policy'?policySaveNotice(result,latest):action==='check'?'启动条件已检查。':action==='submit'?'方案已提交审核。':action==='approve'?'方案已批准。':action==='return'?'方案已退回修改。':'方案已启用；已有入组保持原版本。');
   if(inputEpoch===editEpoch.current){reasonRef.current='';setReason('');}changed.current();
  }catch(e){if(token===seq.current){setUnknown(Boolean(mutation.current.pending()));if(committed)refreshCommitted.current=true;setVerified(!committed&&!e.unknown&&e.status!==401&&e.status!==403);setError(committed?'操作已完成，但当前状态无法核对；请检查连接后重试。':e.status===409?'方案或政策已变化，请核对最新版本；输入已保留。':e.message);}}
  finally{if(writing.current===write){writing.current=null;if(token===seq.current)setBusy(false);}}
 }

 useEffect(()=>{
  if(!staleRevision){checkedRevision.current=null;return;}
  if(editorBlocked||!verified||flowBusy||unknown||flowRecord?.pending)return;
  // A read already in progress may still be for the previous revision.
  // Its result changes view and schedules one fresh read when necessary.
  if(read.current||checkedRevision.current===protocolRevision)return;
  checkedRevision.current=protocolRevision;
  void refresh(false);
 },[protocolRevision,view,staleRevision,editorBlocked,verified,flowBusy,unknown,flowRecord?.pending]);
 useEffect(()=>{
  if(!flowBusy||!['approving','activating'].includes(flowStage))return;
  const timer=setTimeout(()=>setSlowStage(flowStage),4000);
  return()=>{clearTimeout(timer);setSlowStage(null);};
 },[flowBusy,flowStage]);
 // The same proof is read once per pending operation and visible status.
 // A late transition, reconnect, or tab restoration may justify another read.
 function probeKey(){
  const p=workflow.current.pending();
  return p&&JSON.stringify([confirmationIdentity(),p.requestKey,state.current?.protocol.status]);
 }
 useEffect(()=>{
  if(flowBusy||busy||flowToken.current||writing.current||!verified||!view?.capabilities?.canManageRelease||!flowRecord?.pending||flowRecord.kind==='submit')return;
  const key=probeKey();
  if(!key||autoProbe.current===key)return;
  autoProbe.current=key;
  void flowAction('autoRecover');
 },[flowRecord,flowBusy,busy,verified,view]);

 async function flowAction(name,snapshot=null){
  const reading=name==='recover'||name==='autoRecover';
  if(writing.current||flowToken.current||!verified||!state.current?.capabilities?.canManageRelease||mutation.current.pending()||(!reading&&(edited.current||reasonRef.current.trim()||migrationDirty||blocked)))return;
  const bound=confirmationIdentity();if(!bound)return;
  bindWorkflow();
  const token=Symbol('release-ui'),inputEpoch=editEpoch.current;
  flowToken.current=token;++seq.current;if(!reading)writing.current=token;
  const current=()=>flowToken.current===token&&bound===confirmationIdentity();
  if(name==='retry')autoProbe.current=null;
  setFlowBusy(true);setBusy(true);setFlowRetry(false);setError('');setNotice('');
  if(reading||name==='retry')setFlowStage('recovering');
  let confirmed=null;
  try{
   const session=workflow.current;
   const result=name==='start'?await session.start(snapshot)
    :name==='activate'?await session.activate(snapshot)
    :name==='submit'?await session.startSubmission(snapshot)
    :reading?await session.recover({automatic:name==='autoRecover'})
    :name==='retry'?await session.retryOriginal()
    :name==='continueSubmit'?await session.continueSubmission():await session.continueActivation();
   if(!current())return;
   if(!result){setError('原操作属于其他页面上下文，请返回原页面核对。');return;}
   if(result.found===false){
    const pending=session.pending();
    const latest=pending&&session.checkpoint().kind!=='submit'?await workflowClient.current.request(root+'/release'):state.current;
    if(!current())return;
    if(latest!==state.current)apply(latest,false);
    if(!current())return;
    const eligible=session.canRetry(latest);
    if(eligible)autoProbe.current=probeKey();
    setFlowRetry(eligible);
    setError(eligible?'暂未查到原操作结果。可继续核对，或按原请求重试。'
     :latest.protocol.status==='executing'?'方案当前已启用，但本次操作结果仍待核对，无需重复启用。'
     :'暂未查到原操作结果，请继续核对。');
    return;
   }
   confirmed=result.result;
   if(confirmed)setFlowStage('refreshing');
   const latest=result.view??await workflowClient.current.request(root+'/release');
   if(!current())return;
   apply(latest,inputEpoch===editEpoch.current&&!edited.current&&!reasonRef.current.trim());
   if(!current())return;
   const checkpoint=session.checkpoint(),status=latest.protocol.status;
   const message=result.blockedByEdits?'上一步已核定，请先保存当前修改，再继续。'
    :result.phase==='currentComplete'?'当前状态已由现有操作完成；本次没有再次提交或启用。'
    :result.phase==='blocked'?'检查已完成，启动条件仍需处理，尚未提交审核。'
    :checkpoint?.phase==='approved'?(status==='approved'?'方案已批准，尚未启用；请明确继续启用。':'批准结果已核定，请核对当前方案状态。')
    :checkpoint?.phase==='checked'?(status==='draft'?'检查结果已核定，尚未提交；请明确继续提交审核。':'检查结果已核定，请核对当前方案状态。')
    :status==='executing'&&confirmed?.receipt?.action==='protocol.activate'?(name==='activate'?'方案已启用；已有入组保持原版本。':'方案已批准并启用；已有入组保持原版本。')
    :status==='pending_review'&&confirmed?.receipt?.action==='protocol.submit'?'方案已提交审核。':'操作已核实，请以当前方案状态为准。';
   setNotice(message);changed.current();
  }catch(e){
   if(!current())return;
   const cp=workflow.current.checkpoint();
   if(confirmed){
    confirmedReceipt.current={action:'workflow',result:confirmed};refreshCommitted.current=true;
    setVerified(false);setError('操作已完成，但当前状态无法核对；请检查连接后重试。');
   }else if(cp?.pending&&cp.kind!=='submit'&&!reading&&e.unknown&&(!e.status||[408,499].includes(e.status)||e.status>=500)&&!e.blockedByEdits){
    setFlowStage('recovering');
   }else{
    if(cp?.pending)autoProbe.current=probeKey();
    setError(e.message);
    if(cp?.phase==='approved'&&!cp.pending)setNotice('方案已批准，尚未启用；已完成的批准不会重复。');
    if(cp?.phase==='checked'&&!cp.pending)setNotice('检查已完成，尚未提交；请核对当前状态后继续。');
    if(e.latest)apply(e.latest,false);
   }
   if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));
  }finally{
   if(flowToken.current===token){flowToken.current=null;setFlowBusy(false);setFlowRecord(workflow.current.checkpoint());if(!writing.current||writing.current===token)setBusy(false);}
   if(writing.current===token)writing.current=null;
  }
 }
 function action(name){try{
  if(name==='check'&&state.current?.protocol.status==='draft'&&!state.current.policy){
   if(!state.current.capabilities?.canManageRelease||!state.current.capabilities.canCheck||!verified||blocked||busy||unknown||edited.current||migrationDirty||flowRecord||flowBusy)return;
   setNotice('请先填写并保存研究政策，再检查启动条件。');
   const first=host.current?.querySelector('.ep-policy form details');
   if(first){
    first.open=true;
    first.querySelector('select')?.focus();
    first.scrollIntoView?.({block:'center'});
   }
   return;
  }
  if(name==='approveActivate'){openConfirm({name,snapshot:structuredClone(state.current),inputEpoch:editEpoch.current,identity:confirmationIdentity(),trigger:document.activeElement});return;}
  if(name==='submit'&&state.current.capabilities.canSubmitWithCheck){void flowAction('submit',structuredClone(state.current));return;}
  const body=releaseBody(name,state.current.protocol,state.current.policy,reason);if(['approve','activate'].includes(name)){openConfirm({name,body,snapshot:structuredClone(state.current),identity:confirmationIdentity(),inputEpoch:editEpoch.current,trigger:document.activeElement});return;}void command(name,body);
 }catch(e){setError(e.message);}}
 useEffect(()=>{onDirtyChange(dirty||unknown||Boolean(reason.trim())||migrationDirty||Boolean(flowRecord?.pending)||Boolean(writing.current));return()=>onDirtyChange(false);},[dirty,unknown,reason,migrationDirty,flowRecord,flowBusy,busy,onDirtyChange]);
 const cap=view?.capabilities??{},primary=releaseAction(view?.protocol?.status,cap),editable=verified&&cap.canManageRelease&&view?.protocol?.status==='draft'&&!unknown&&!blocked&&!flowRecord&&!flowBusy,findings=view?.release?.currentFindings?.filter(x=>x.blocking)??[],issues=visibleReleaseIssues(view);
 return <div ref={host} className="ep-release"><Card title="方案审核与启用">
 {staleRevision&&!editorBlocked&&verified&&<p role="status">{busy?'正在核对最新方案…':<>方案版本已变化，请核对后再提交。<Button onClick={()=>{onChanged();void refresh(false);}}>核对方案</Button></>}</p>}
 <p>{view?'方案状态：'+protocolStatusLabel(view.protocol.status):'正在核对方案状态…'}</p>{error&&<p role="alert" className="ep-error">{error}{dirty&&error.includes("已变化")&&<Button onClick={e=>openConfirm({name:"reload",trigger:e.currentTarget})}>核对最新政策</Button>}{!verified&&!unknown&&<Button disabled={busy} onClick={()=>void refresh(false)}>重新核对</Button>}</p>}{notice&&<p role="status">{notice}</p>}{flowBusy&&<p role="status">{slowStage&&slowStage===flowStage?'正在等待'+(flowStage==='approving'?'批准':'启用')+'结果。连接中断后将自动核对，请勿重复提交。':({checking:'正在检查启动条件…',submitting:'正在提交审核…',approving:'正在批准方案…',activating:'正在启用方案…',approved:'方案已批准，正在核对启用条件…',recovering:'正在核对上次操作结果，请勿重复提交…',refreshing:'操作已完成，正在更新方案状态…'})[flowStage]??'正在核对原操作…'}</p>}{flowRecord?.pending&&!flowBusy&&!error&&<p role="status">上次操作结果待核对，原请求已保留。</p>}{view&&<><AnalysisStatus personnelLink={personnelLink} access={view.analysisAccess} studyId={studyId} protocol={view.protocol} sections={sections} dirty={dirty}/><p>{!issues.some(code=>code.startsWith("pair_"))&&view.release?.gate?.ready&&view.fixedReferences?.ready?(view.protocol.status==='draft'?'方案检查已满足；政策仍须按审核要求确认。':'方案检查已满足。'):'启动条件仍需核对。'}</p>{(issues.length>0||findings.length>0||view.fixedReferences?.issues?.length>0)&&<ul>{[...new Set(issues.map(policyIssueLabel))].map(x=><li key={x}>{x}</li>)}{findings.map((x,i)=><li key={x.code??i}>{x.code==='timepoints'?'请补齐每次访视的起始事件、相对起始日和允许提前、延后的天数。':x.title||'方案内容待核对'}</li>)}{view.fixedReferences?.issues?.map((x,i)=><li key={x.code??i}>{x.message||'采集版本待核对'}</li>)}</ul>}<div className="ep-actions">{cap.canCheck&&<Button disabled={!verified||busy||unknown||dirty||migrationDirty||blocked||Boolean(flowRecord)||flowBusy} onClick={()=>action('check')}>检查启动条件</Button>}{primary&&!flowRecord&&<Button primary disabled={!verified||busy||unknown||dirty||migrationDirty||blocked||Boolean(flowRecord)||flowBusy} onClick={()=>action(primary)}>{labels[primary]}</Button>}{primary==='approveActivate'&&!flowRecord&&<Button disabled={!verified||busy||unknown||dirty||migrationDirty||blocked} onClick={()=>action('approve')}>仅批准</Button>}{flowRecord&&!flowRecord.pending&&<Button primary disabled={!verified||busy||dirty||migrationDirty||blocked} onClick={()=>void flowAction(flowRecord.kind==='submit'?'continueSubmit':'continueActivate')}>{view.protocol.status===(flowRecord.kind==='submit'?'pending_review':'executing')?'核对当前完成状态':flowRecord.kind==='submit'?'继续提交审核':'继续启用'}</Button>}{flowRecord?.pending&&!flowBusy&&<><Button primary disabled={!verified||busy} onClick={()=>void flowAction('recover')}>核对上次{flowRecord.pending.action==='check'?'检查':flowRecord.pending.action==='submit'?'提交':flowRecord.pending.action==='approve'?'批准':'启用'}结果</Button>{flowRetry&&workflow.current.canRetry(view)&&<Button disabled={!verified||busy||dirty||migrationDirty||blocked||Boolean(reason.trim())} onClick={()=>void flowAction('retry')}>按原请求重试</Button>}</>}{cap.canReturn&&<><label className="ep-label">退回原因<textarea aria-label="退回原因" rows="2" disabled={busy||Boolean(flowRecord)||flowBusy} value={reason} onChange={e=>{editEpoch.current++;reasonRef.current=e.target.value;setReason(e.target.value);}}/></label><Button disabled={!verified||busy||unknown||dirty||migrationDirty||blocked||Boolean(flowRecord)||flowBusy} onClick={()=>action('return')}>退回修改</Button></>}{unknown&&<Button disabled={!verified||busy} onClick={()=>{const p=mutation.current.pending();if(p)void command(p.path.slice(root.length+1),p.body,true);}}>核对上次操作结果</Button>}</div>{unknown&&retryAllowed&&<Button disabled={!verified||busy} onClick={()=>{const p=mutation.current.pending();if(p)void command(p.path.slice(root.length+1),p.body,true,true);}}>重新提交原操作</Button>}{(dirty||blocked)&&<p>请先保存当前修改，再继续方案操作。</p>}{view.protocol.status==='executing'&&<p>已有入组保持原方案版本。{!dirty&&!blocked&&(view.canOpenSubjects?<a href={studyDataHref(studyId)}>进入受试者管理</a>:'请由有受试者管理权限的研究人员办理入组与采集。')}</p>}{['approved','executing'].includes(view.protocol.status)&&actor.current&&<ExecutionMigration key={actor.current} studyId={studyId} protocolId={protocolId} revision={view.protocol.revision} actor={actor.current} canManage={cap.canManageRelease} enabled={verified&&!busy&&!unknown&&!dirty&&!blocked&&!flowRecord&&!flowBusy} onDirtyChange={setMigrationDirty} onChanged={()=>changed.current()}/>}</>}</Card>{sections&&<ExecutionPolicyPanel policy={dirty?policyBase.current:view?.policy} sections={sections} canEdit={editable} busy={busy} dirty={dirty} unknown={unknown} onChange={change} onSave={body=>void command('policy',body)} onRetry={()=>void command('policy',null,true)}/>} {confirm&&<ConfirmDialog title={confirm.name==='approveActivate'?'批准并启用此方案？':confirm.name==='reload'?'读取最新政策？':confirm.name==='activate'?'启用此方案？':'批准此方案？'} confirmLabel={confirm.name==='reload'?'放弃修改并读取':labels[confirm.name]} returnFocus={confirm.trigger} fallbackFocus={host.current?.querySelector('button')} onCancel={()=>{if(confirmCurrent.current===confirm)closeConfirm();}} confirmDisabled={busy||flowBusy} onConfirm={()=>{const c=confirm;if(confirmCurrent.current!==c)return;if(c.name!=='reload'&&(!c.identity||c.identity!==confirmationIdentity())){closeConfirm();setError('登录状态或页面已变化，请重新核对后确认。');return;}closeConfirm();if(c.name!=='reload'&&!writeAllowedRef.current()){setError('请先保存当前修改，再继续方案操作。');return;}if(c.name==='approveActivate'||c.name==='activate'){if(c.inputEpoch!==editEpoch.current){setError('当前输入或身份已变化，请重新核对后确认。');return;}void flowAction(c.name==='activate'?'activate':'start',c.snapshot);return;}if(c.inputEpoch!==undefined&&c.inputEpoch!==editEpoch.current){setError('当前输入已变化，请重新核对后确认。');return;}if(c.name==='reload'){setError('');void refresh(true);}else void command(c.name,c.body);}}><p>{confirm.name!=='reload'&&<>方案 v{confirm.snapshot?.protocol.versionNumber??'待核对'} · 政策 v{confirm.snapshot?.policy.versionNumber??'待核对'}。 </>}{confirm.name==='reload'?'当前未保存的政策输入将被放弃，可取消并继续核对。':confirm.name==='approveActivate'?'批准当前固定方案和政策后，立即启用以用于后续入组；已有入组保留原版本。':confirm.name==='activate'?'启用后用于后续入组，已有入组保留原版本。':'确认已核对当前方案和研究政策，批准此版本。'}</p></ConfirmDialog>}</div>;
}
