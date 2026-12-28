import {useEffect,useRef,useState} from 'react';
import {createCaptureClient} from '../../src/formal-capture-session.js';
import {getPlatformUser} from '../../src/platform-user.js';
import {actionLabels,checkProposal,confirmsFeatureAction,featureActions,featurePath,validFeatureMarker,validFeatureView} from '../../src/feature-pairs.js';

const next={
 submit:'特征计划已提交，等待独立审批。',approve:'已批准，请由申请人提取特征。',reject:'已退回，请核对审核意见。',
 extract:'提取结束，请核对每件结果及失败原因，等待独立放行。',release:'已放行，请由申请人确认配对。',
 pair:'已计算配对，请逐项核对有效人数及变化。',revoke:'已撤销，旧依据不能继续使用。'
};
const feedback={
 ANALYSIS_USE_POLICY_UNAVAILABLE:'当前方案未满足合成分析的使用条件。请由方案负责人核对获批的数据用途和适用范围，无需重复上传原件。',
 ANALYSIS_FORBIDDEN:'当前账号无分析权限，请联系研究负责人核对课题组授权。',
 FEATURE_VISIT_PAIR_INVALID:'请由方案负责人核对基线和复测访视的舌图、语音和脑电必采设置。',
 FEATURE_NO_PAIR:'没有可配对的同类原件。请核对同一人两次访视的质量、图像尺寸、采样率和申请参数。',
 FEATURE_SOURCE_CHANGED:'访视、原件或审批状态已变化，请重新核对。',
 FEATURE_AUTHORITY_REQUIRED:'请核对研究权限、原件归属与独立审核身份。',
 FEATURE_STUDY_UNAVAILABLE:'请先核对当前执行方案、获批的数据用途和访视安排。',
 FEATURE_NO_MATERIAL:'请先完成所选访视的原件归档、技术质控和访视核对。',
 FEATURE_DUPLICATE:'相同范围或原件已存在，请刷新计划并检查本次访视是否重复归档。',
 FEATURE_DECODE_UNAVAILABLE:'暂时无法核对原件，请稍后重新核对提取记录。',
 FEATURE_ORIGINAL_INVALID:'原件格式或选区无法核实，请核对访视原件与参数。',
 FEATURE_RELEASE_REQUIRED:'请先核对当前审批与放行记录。'
};
function pendingKey(scope){return 'rh-feature-pending:'+scope.accountId+':'+scope.studyId;}
function restore(scope){
 try{
  const m=JSON.parse(sessionStorage.getItem(pendingKey(scope)));
  if(validFeatureMarker(m,scope))return m;
 }catch{/* A storage failure must prevent writes, not read-only access. */}
 return null;
}
// A later decision proves the original version can no longer be released.
// Only the matching receipt can attribute the operation to this request.
function advancedRelease(data,m){
 if(m.action!=='release'||data.receipt!=null)return false;
 const plan=data.plans.find(p=>p.id===m.planId);
 if(!plan||plan.version<=m.version||plan.decisions?.length!==plan.version||plan.decisions[m.version-1]?.action!=='extract')return false;
 const decision=plan.decisions[m.version].action;
 if(decision==='reject')return plan.status==='rejected';
 if(decision!=='release')return false;
 const last=plan.decisions.at(-1).action;
 return plan.status==='stale'||plan.status==='released'&&last==='release'||
   plan.status==='paired'&&last==='pair'||plan.status==='revoked'&&last==='revoke';
}
export default function useFeaturePairs(scope,enabled){
 const [view,setView]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState(()=>restore(scope)),[completed,setCompleted]=useState(null);
 const [retry,setRetry]=useState(null),[revision,setRevision]=useState(0);
 const resync=useRef(false),channel=useRef(null),active=useRef(enabled);
 active.current=enabled;
 const marker=useRef(pending),original=useRef(null),inFlight=useRef(false),epoch=useRef(0),client=useRef();
 if(!client.current)client.current=createCaptureClient({requestTimeoutMs:90000});
 function sameActor(){
  const u=getPlatformUser();
  return u.authenticated&&u.id===scope.accountId;
 }
 function notify(){
  try{channel.current?.postMessage('refresh');}catch{/* focus and visibility events also revalidate */}
 }
 function clearMarker(){
  try{sessionStorage.removeItem(pendingKey(scope));}catch{}
  marker.current=null;original.current=null;setRetry(null);setPending(null);
 }
 function fail(e){
  setView(null);setNotice('');setError(feedback[e.code]??e.message);
  if([401,403,404].includes(e.status)){
   original.current=null;setRetry(null);setRevision(n=>n+1);
   if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));
  }
 }
 function accept(data,m){
  if(!sameActor()||!validFeatureView(data,scope))throw Object.assign(Error('本次研究范围或结果无法核对，请重新读取。'),{unknown:true});
  if(m){
   if(advancedRelease(data,m)){
    clearMarker();setView(data);setError('');
    setNotice('原放行请求未查到回执，计划已有后续决定。请核对当前操作记录，无需重复放行。');
    return false;
   }
   if(!confirmsFeatureAction(data,m)){
    // The server can still be processing the request. Keep plans read-only.
    // Only no-input commands can be reconstructed after a refresh.
    const plan=data.plans.find(p=>p.id===m.planId&&p.version===m.version);
    const allowed=m.action==='submit'?data.canSubmit&&data.protocolVersionId===original.current?.protocolVersionId&&!checkProposal(original.current.definition,data):
      !!plan&&featureActions(plan).includes(m.action);
    if(allowed&&!original.current&&['extract','pair'].includes(m.action))
     original.current={action:m.action,planId:m.planId,version:m.version};
    setRetry(allowed&&data.receipt==null?original.current:null);
    setError('尚未查到“'+actionLabels[m.action]+'”的完成记录，可能仍在处理。请稍后重新核对。');
    setView(data);return false;
   }
   if(m.action==='release'&&data.receipt.version!==m.version+1)throw Object.assign(Error('放行回执版本不匹配，请重新核对。'),{unknown:true});
   clearMarker();setCompleted(data.receipt);
   // Every verified transition invalidates other tabs. Send no plan or account data.
   notify();
   const current=data.plans.find(p=>p.id===data.receipt.planId);
   setNotice(current.version===data.receipt.version&&current.status!=='stale'?
    current.noMeasuredPair?'提取结束，无有效配对，请核对逐件结果。':next[m.action]:'已核对上次操作，当前状态已变化，请以计划记录为准。');
  }else setNotice('');
  setError('');setView(data);return true;
 }
 function finish(token){
  if(token!==epoch.current)return;
  inFlight.current=false;setBusy(false);
  const again=resync.current;
  resync.current=false;
  if(again&&active.current)void read();
 }
 async function read(){
  if(inFlight.current||!sameActor())return;
  const token=epoch.current,m=marker.current;
  inFlight.current=true;setBusy(true);setRetry(null);
  try{
   const data=await client.current.request(featurePath(scope.studyId,m?.requestKey));
   if(token===epoch.current)accept(data,m);
  }catch(e){if(token===epoch.current&&!e.stale)fail(e);}
  finally{finish(token);}
 }
 // Only a command key and its target survive a refresh. A lost response
 // always triggers a read. Retrying a write needs a new human confirmation.
 async function send(body){
  if(!enabled||inFlight.current||!sameActor()||marker.current&&body!==original.current)return;
  const token=epoch.current;
  inFlight.current=true;setBusy(true);
  const check=async()=>{
   if(token!==epoch.current||!sameActor()||!active.current)return;
   if(body.action!=='release')return write(body,token);
   const previous=marker.current;
   const data=await client.current.request(featurePath(scope.studyId,previous?.requestKey));
   if(token!==epoch.current||!active.current||!sameActor())return;
   if(previous){
    if(accept(data,previous)||!marker.current||data.receipt!=null)return;
   }else accept(data,null);
   const plan=data.plans.find(p=>p.id===body.planId);
   if(!plan||plan.version!==body.version||!featureActions(plan).includes('release')){
    if(!previous)setNotice('计划已有变化，请核对当前操作记录。本次没有重复放行。');
    return;
   }
   await write(body,token);
  };
  try{
   // Serialize simultaneous confirmations. Every waiter re-reads server state.
   if(body.action==='release'&&globalThis.navigator?.locks)await navigator.locks.request('rh-feature-release:'+scope.studyId+':'+body.planId,check);
   else await check();
  }catch(e){if(token===epoch.current&&!e.stale)fail(e);}
  finally{finish(token);}
 }
 async function write(body,token){
  const m=marker.current??{...scope,requestKey:crypto.randomUUID(),action:body.action,planId:body.planId??null,version:body.version??null};
  if(!validFeatureMarker(m,scope))return;
  try{sessionStorage.setItem(pendingKey(scope),JSON.stringify(m));}
  catch{setError('浏览器无法保留操作核对记录，本次未提交。请允许会话存储后继续。');return;}
  marker.current=m;original.current=body;setPending(m);setRetry(null);setCompleted(null);
  setNotice('');setError('');
  try{
   const data=await client.current.request(featurePath(scope.studyId),{method:'POST',body:{...body,requestKey:m.requestKey}});
   if(token===epoch.current&&!accept(data,m))resync.current=true;
  }catch(e){
   if(token!==epoch.current||e.stale)return;
   if(e.unknown||[408,429].includes(e.status)){setView(null);resync.current=true;}
   else{
    clearMarker();
    if(e.status===400||e.status===422)setError('填写内容未通过校验，请核对参数、选区和采样范围。');
    else fail(e);
   }
  }
 }
 useEffect(()=>{
  if(!enabled||(!view&&!pending))return;
  const refresh=()=>{
   if(inFlight.current)resync.current=true;
   else void read();
  };
  let listener;
  try{
   listener=new BroadcastChannel('rh-feature-release');
   listener.onmessage=refresh;channel.current=listener;
  }catch{/* unsupported browsers still reconcile on return */}
  window.addEventListener('online',refresh);
  return()=>{window.removeEventListener('online',refresh);listener?.close();channel.current=null;};
 },[enabled,!!view,!!pending]);
 useEffect(()=>()=>{
  epoch.current++;client.current.invalidate();inFlight.current=false;
 },[]);
 return {view,busy,pending,error,notice,completed,retry,read,send,revision};
}
