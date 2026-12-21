import React,{useCallback,useEffect,useRef,useState} from 'react';
import ConfirmDialog from './ConfirmDialog.jsx';
import {Button,Card} from './Components.jsx';
import {createKnowledgeClient,resolveKnowledgeScope,canUseResearchPlans} from '../../src/knowledge-session.js';
import {createDesignReadFence,createDesignRefreshGate,makeDesignWorkspaceUrl} from '../../src/research-design-session.js';
import {readPreparationLocation,mergePreparationRead,matchesPreparationSave,preparationDraftDirty} from '../../src/research-execution-preparation-session.js';
import PreparationHandoff from './PreparationHandoff.jsx';
import PreparationForm from './ResearchExecutionPreparationForm.jsx';
import PreparationCheck from './ResearchExecutionPreparationCheck.jsx';
import PreparationHistory from './ResearchExecutionPreparationHistory.jsx';
import PreparationOpinions from './ResearchExecutionPreparationOpinions.jsx';
import Markdown from '../../src/knowledge-reuse/components/Markdown';
import './research-execution-preparation.css';
import {makeSyntheticEdcUrl} from '../../src/synthetic-edc-session.js';
const empty=()=>({view:null,draft:null,dirty:false,history:null,preview:null,notice:''});
export default function ResearchExecutionPreparation(){
 const [confirm,setConfirm]=useState(null);
 const [data,render]=useState(empty),[profile,setProfile]=useState(null),[scope,setScope]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[rebindReason,setRebindReason]=useState(''),[rebindError,setRebindError]=useState('');
 const live=useRef(empty()),client=useRef(null),route=useRef(null),fence=useRef(createDesignReadFence()),gate=useRef(createDesignRefreshGate()),operation=useRef(null),keys=useRef(new Map()),errorRef=useRef(null),identity=useRef(0),rebindRef=useRef(null);
 function state(next){live.current=typeof next==='function'?next(live.current):next;render(live.current);}
 const opinionDirty=useCallback(value=>state(old=>old.view?{...old,opinionDirty:value,dirty:value||old.configDirty||old.rebindDirty}:old),[]);
 function invalidateReadable(message,identityLost=false){setConfirm(null);keys.current.clear();identity.current++;fence.current.invalidate();gate.current.invalidate();operation.current=null;state(empty());setBusy(false);setFeedback('');setError(message);setRebindReason('');setRebindError('');if(identityLost){setProfile(null);setScope(null);client.current=null;}}
 function reject(e,token){if(!fence.current.current(token))return;if(e.status===401||e.status===403)invalidateReadable(e.message,true);else setError(e.message);}
 function apply(value,force=false){if(value.sourceStatus==='restricted'){invalidateReadable(value.message??'当前资料或授权失效，已清除读取内容。');return false;}const next=mergePreparationRead(live.current,value,force);if(value.version!==live.current.view?.version)setFeedback('');state(next);if(force){setRebindReason('');setRebindError('');}return true;}
 async function initialize(){setConfirm(null);keys.current.clear();identity.current++;gate.current.invalidate();const token=fence.current.begin();operation.current=null;state(empty());setRebindReason('');setProfile(null);setScope(null);client.current=null;setBusy(true);setError('');setFeedback('');
  try{const parsed=readPreparationLocation('s11',location.search);route.current=parsed;if(!import.meta.env.VITE_AUTH_TENANT_SLUG)throw Error("执行准备暂不可用，请稍后重试。");const res=await fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});if(!res.ok)throw Object.assign(Error("请先登录后打开执行准备。"),{status:res.status});const user=await res.json(),authorized=resolveKnowledgeScope(user,parsed.scope.studyGroupId,parsed.scope.researchProjectId);if(!authorized||authorized.studyGroupId!==parsed.scope.studyGroupId||authorized.researchProjectId!==parsed.scope.researchProjectId||!canUseResearchPlans(user,authorized))throw Object.assign(Error("当前账号无权访问本研究草稿；此入口不增加研究或操作权限。"),{status:403});const api=createKnowledgeClient({scope:()=>authorized}),value=await api.get('/research-plan-drafts/'+parsed.planId+'/execution-preparation');if(!fence.current.current(token))return;client.current=api;setProfile(user);setScope(authorized);apply(value,true);
  }catch(e){reject(e,token);}finally{if(fence.current.current(token))setBusy(false);}
 }
 async function refresh(force=false){if(!client.current||operation.current)return;const reading=gate.current.begin(force);if(!reading)return;const token=fence.current.begin();try{const value=await client.current.get('/research-plan-drafts/'+route.current.planId+'/execution-preparation');if(fence.current.current(token)){setError('');apply(value,force);}}catch(e){reject(e,token);}finally{if(gate.current.finish(reading))void refresh(true);}}
 useEffect(()=>{void initialize();const auth=()=>void initialize(),focus=()=>void refresh();window.addEventListener('qiyan:auth-changed',auth);window.addEventListener('focus',focus);const timer=setInterval(()=>{if(!document.hidden)void refresh();},15000),unload=e=>{if(live.current.dirty||operation.current){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',unload);return()=>{fence.current.invalidate();gate.current.invalidate();client.current=null;clearInterval(timer);window.removeEventListener('qiyan:auth-changed',auth);window.removeEventListener('focus',focus);window.removeEventListener('beforeunload',unload);};},[]);
 useEffect(()=>{if(error)errorRef.current?.focus();},[error]);
 async function write(kind,payload){if(operation.current||!client.current||!live.current.view)return;const p=live.current.view,token=fence.current.begin();operation.current=token;setBusy(true);setError('');setFeedback('');
  try{const base={baseVersionNo:p.version,...payload};if(kind!=='previews'){const signature=JSON.stringify([kind,base]);if(!keys.current.has(signature))keys.current.set(signature,'prep-'+crypto.randomUUID());base.requestKey=keys.current.get(signature);}
   const response=await client.current.post('/research-plan-drafts/'+p.id+'/execution-preparation/'+kind,base);if(!fence.current.current(token))return;if(kind==='previews'){state(previous=>({...previous,preview:response}));requestAnimationFrame(()=>document.getElementById('ep-preview-result')?.focus());}else{if(!apply(response,true))return;setFeedback(kind==='jobs'?'核对请求已入队，等待实际执行；不会自动重发。':kind==='rebindings'?'已重绑当前方案基准；原配置保留，新核对尚未生成。':kind==='decisions'?'已记录本人核对意见；不代表问题修复或专业批准。':'已保存执行准备草稿 v'+response.version+'。');}
  }catch(e){
   if(kind==='versions'&&fence.current.current(token)&&(e.status===0||e.status>=500)){
    try{
     const current=await client.current.get('/research-plan-drafts/'+p.id+'/execution-preparation');
     if(!fence.current.current(token))return;
     if(current.sourceStatus==='restricted'){apply(current);return;}
     if(matchesPreparationSave(current,p,payload.config)){
      apply(current,true);
      setFeedback('已重新核对，执行准备草稿 v'+current.version+' 与本次提交一致。');
      return;
     }
     if(current.sourceStatus!=='current')apply(current);
    }catch(readError){
     if([401,403].includes(readError.status)){reject(readError,token);return;}
    }
   }
   reject(e,token);
  }finally{if(operation.current===token){operation.current=null;setBusy(false);}}
 }
 async function readVersion(version){const token=identity.current,api=client.current;if(!api)throw Error('会话已失效。');try{const value=await api.get('/research-plan-drafts/'+route.current.planId+'/execution-preparation/versions/'+version);if(token!==identity.current)throw Error('身份或对象已变化，历史不再交付。');if(value.sourceStatus==='restricted'){apply(value,true);throw Error(value.message);}return value;}catch(e){if([401,403].includes(e.status)&&token===identity.current)reject(e,fence.current.begin());throw e;}}
 const view=data.view,running=['queued','processing'].includes(view?.job?.status),disabled=view&&(view.sourceStatus!=='current'||view.preparationStatus==='stale'||running);
 return <main className="platform-main execution-preparation"><div className="wf-content ep-content">
  {confirm&&<ConfirmDialog title={confirm.kind==='discard'?'放弃未保存的修改？':'将当前配置对应到新版方案？'} confirmLabel={confirm.kind==='discard'?'放弃修改':'确认更新基准'} danger={confirm.kind==='discard'} onCancel={()=>setConfirm(null)} onConfirm={()=>{
   setConfirm(null);
   if(confirm.kind==='discard')void refresh(true);
   else if(view?.version===confirm.version&&!data.configDirty&&!data.opinionDirty)void write('rebindings',{reason:confirm.reason});
   else setError('方案或输入已变化，请重新核对。');
  }}>{confirm.kind==='discard'?'重新读取当前方案和已保存配置。':'保留原配置与历史，后续请逐项核对新版方案与配置的差异。'}</ConfirmDialog>}
  <section className="ep-summary ep-basis"><h2>{view?.pico?.question||'研究执行准备'}</h2>
   {view&&<><p>方案草稿 v{view.version} · {view.revisionNo>0?'执行准备第 '+view.revisionNo+' 版 · ':''}{view.preparationStatus==='empty'?(view.sourceStatus==='current'?'候选尚未保存':'需核对来源后生成候选'):view.preparationStatus==='current'?'配置与当前方案链一致':'上游方案已变化，配置只读'}</p><p>{view.candidate?'请核对访视、分组和结局类型。':'当前方案基准 v'+(view.basis?.versionNo??view.version)+'。'}仅保存本人草稿，不启动正式采集。</p>{view.preparationStatus==='stale'&&<p role="alert">请核对方案变更后再更新配置基准。</p>}{view.sourceStatus!=='current'&&<p role="alert">来源已变化，本配置与试填只读；先返回设计核对资料。</p>}<details><summary>核对已确认PICO与方案原文</summary><div className="ep-reading"><p>{view.pico?.question}</p>{['p','i','c','o'].map(k=><p key={k}>{k.toUpperCase()}：{view.pico?.[k]}</p>)}<Markdown allowImages={false} headingOffset={2}>{view.contentMd}</Markdown></div></details></>}
   <div className="ep-actions"><Button disabled={busy} onClick={()=>client.current?void refresh():void initialize()}>刷新执行准备</Button>{data.dirty&&<Button disabled={busy} onClick={()=>{setConfirm({kind:'discard'});}}>放弃未保存修改</Button>}{scope&&view&&<><a href={makeDesignWorkspaceUrl('q01',scope,view.id)}>返回研究方案</a><a href={makeDesignWorkspaceUrl('s07',scope,view.id)}>返回研究设计</a><a href={makeDesignWorkspaceUrl('q02',scope)}>我的研究设计草稿</a></>}</div></section>
  {error&&<p ref={errorRef} role="alert" tabIndex={-1} className="ep-error">{error} {data.dirty?'未保存输入保留，不自动提交或覆盖。':''}</p>}{feedback&&!view?.candidateMode&&<p role="status" className="ep-notice">{feedback}</p>}{data.notice&&!error&&<p role="status" className="ep-notice">{data.notice}</p>}{busy&&!view&&<p role="status">正在读取本人执行准备草稿…</p>}{error&&!profile&&!busy&&<a href="/pages/p003/">前往登录</a>}
  {view&&<>
   {view.preparationStatus==='stale'&&view.sourceStatus==='current'&&<Card title="核对上游变更并显式重绑"><p>仅建立本人准备的新方案基准，保留原配置与历史；旧AI及意见不沿用，不调用模型，也不是批准研究。</p><form noValidate onSubmit={e=>{e.preventDefault();if(!rebindReason.trim()||rebindReason.length>600){setRebindError('请填写1–600字重绑理由。');rebindRef.current?.focus();return;}setRebindError('');setConfirm({kind:'rebind',version:view.version,reason:rebindReason.trim()});}}><label className="ep-label" htmlFor="ep-rebind-reason">重绑理由<textarea id="ep-rebind-reason" aria-label="重绑理由" ref={rebindRef} rows={3} maxLength={600} value={rebindReason} aria-invalid={!!rebindError} aria-describedby={rebindError?'ep-rebind-error':undefined} onChange={e=>{const reason=e.target.value;setRebindReason(reason);setRebindError('');state(old=>({...old,rebindDirty:!!reason,dirty:!!reason||old.configDirty||old.opinionDirty}));}} disabled={busy||running||view.sourceStatus!=='current'}/></label>{rebindError&&<p id="ep-rebind-error" role="alert" className="ep-field-error">{rebindError}</p>}<Button type="submit" disabled={busy||running||view.sourceStatus!=='current'||data.configDirty||data.opinionDirty}>确认重绑当前方案基准</Button></form></Card>}
   {!view.candidateMode&&scope&&view.preparationStatus==='current'&&view.sourceStatus==='current'&&!data.dirty&&<Card title="下一步：合成采集演练"><p>冻结当前已保存配置，建立本人私有记录包；不是正式EDC。</p><a href={makeSyntheticEdcUrl('s03',scope,view.id)}>进入合成采集演练</a></Card>}
   {(!view.candidateMode||view.config||view.candidate)&&<PreparationForm key={view.id+':'+view.version} config={data.draft} view={view} feedback={view.candidateMode?feedback:null} onChange={draft=>{setFeedback('');state(previous=>{const configDirty=preparationDraftDirty(draft,previous.view.config??previous.view.candidate?.config);return{...previous,draft,configDirty,dirty:configDirty||previous.opinionDirty||previous.rebindDirty};});}} onSave={()=>write('versions',{basisVersionNo:view.basis?.versionNo??view.version,config:data.draft})} disabled={disabled||data.opinionDirty} busy={busy} dirty={data.configDirty||!view.config}/>}
   {view.candidateMode&&scope&&view.config?.collection&&view.preparationStatus==='current'&&view.sourceStatus==='current'&&!data.dirty&&
    <PreparationHandoff key={view.id+':handoff:'+view.version} scope={scope} view={view} blocked={busy||running} onLost={invalidateReadable}/>}
   {(!view.candidateMode||view.config)&&<PreparationCheck key={view.id+':'+view.revisionNo+':'+view.sourceStatus+':'+view.preparationStatus} view={view} dirty={data.dirty} busy={busy||running} preview={data.preview} onAnswersChange={()=>state(previous=>({...previous,preview:null}))} onPreview={answers=>write('previews',{revisionNo:view.revisionNo,answers})} onRun={()=>write('jobs',{revisionNo:view.revisionNo})}/>}
   {!view.candidateMode&&<PreparationOpinions key={view.id+':opinions:'+view.version} view={view} busy={busy||running} otherDirty={data.configDirty||data.rebindDirty} onDirty={opinionDirty} onSave={payload=>write('decisions',payload)}/>}
   {(!view.candidateMode||view.config)&&<PreparationHistory key={view.id+':history:'+view.version} view={view} busy={busy||running} onRead={readVersion}/>}
  </>}
 </div></main>;
}
