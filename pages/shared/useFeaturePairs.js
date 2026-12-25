import {useEffect,useRef,useState} from 'react';
import {createCaptureClient} from '../../src/formal-capture-session.js';
import {getPlatformUser} from '../../src/platform-user.js';
import {actionLabels,confirmsFeatureAction,featureActions,featurePath,validFeatureMarker,validFeatureView} from '../../src/feature-pairs.js';

const next={
 submit:'特征计划已提交，等待独立审批。',approve:'已批准，请由申请人提取特征。',reject:'已退回，请核对审核意见。',
 extract:'提取结束，请核对每件结果及失败原因，等待独立放行。',release:'已放行，请由申请人确认配对。',
 pair:'已计算配对，请逐项核对有效人数及变化。',revoke:'已撤销，旧依据不能继续使用。'
};
const feedback={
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
export default function useFeaturePairs(scope,enabled){
 const [view,setView]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState(()=>restore(scope)),[completed,setCompleted]=useState(null);
 const [retry,setRetry]=useState(null),[revision,setRevision]=useState(0);
 const marker=useRef(pending),original=useRef(null),inFlight=useRef(false),epoch=useRef(0),client=useRef();
 if(!client.current)client.current=createCaptureClient({requestTimeoutMs:90000});
 function sameActor(){
  const u=getPlatformUser();
  return u.authenticated&&u.id===scope.accountId;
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
   if(!confirmsFeatureAction(data,m)){
    // The server can still be processing the request. Keep plans read-only.
    // Only no-input commands can be reconstructed after a refresh.
    const plan=data.plans.find(p=>p.id===m.planId&&p.version===m.version);
    const allowed=m.action==='submit'?data.canSubmit&&data.protocolVersionId===original.current?.protocolVersionId:
      !!plan&&featureActions(plan).includes(m.action);
    if(allowed&&!original.current&&['extract','pair'].includes(m.action))
     original.current={action:m.action,planId:m.planId,version:m.version};
    setRetry(allowed&&data.receipt==null?original.current:null);
    setError('尚未查到“'+actionLabels[m.action]+'”的完成记录，可能仍在处理。请稍后重新核对。');
    setView(data);return false;
   }
   clearMarker();setCompleted(data.receipt);
   const current=data.plans.find(p=>p.id===data.receipt.planId);
   setNotice(current.version===data.receipt.version&&current.status!=='stale'?next[m.action]:'已核对上次操作，当前状态已变化，请以计划记录为准。');
  }else setNotice('');
  setError('');setView(data);return true;
 }
 async function read(){
  if(inFlight.current||!sameActor())return;
  const token=epoch.current,m=marker.current;
  inFlight.current=true;setBusy(true);setRetry(null);
  try{
   const data=await client.current.request(featurePath(scope.studyId,m?.requestKey));
   if(token===epoch.current)accept(data,m);
  }catch(e){if(token===epoch.current&&!e.stale)fail(e);}
  finally{if(token===epoch.current){inFlight.current=false;setBusy(false);}}
 }
 // Only a command key and its target survive a refresh. A lost response
 // always triggers a read. Retrying a write needs a new human confirmation.
 async function send(body){
  if(!enabled||inFlight.current||!sameActor()||marker.current&&body!==original.current)return;
  const token=epoch.current,m=marker.current??{...scope,requestKey:crypto.randomUUID(),action:body.action,planId:body.planId??null,version:body.version??null};
  if(!validFeatureMarker(m,scope))return;
  try{sessionStorage.setItem(pendingKey(scope),JSON.stringify(m));}
  catch{setError('浏览器无法保留操作核对记录，本次未提交。请允许会话存储后继续。');return;}
  marker.current=m;original.current=body;setPending(m);setRetry(null);setCompleted(null);
  setNotice('');setError('');inFlight.current=true;setBusy(true);
  let recover=false;
  try{
   const data=await client.current.request(featurePath(scope.studyId),{method:'POST',body:{...body,requestKey:m.requestKey}});
   if(token===epoch.current)recover=!accept(data,m);
  }catch(e){
   if(token!==epoch.current||e.stale)return;
   if(e.unknown||[408,429].includes(e.status)){setView(null);recover=true;}
   else{
    clearMarker();
    if(e.status===400||e.status===422)setError('填写内容未通过校验，请核对参数、选区和采样范围。');
    else fail(e);
   }
  }finally{
   if(token===epoch.current){inFlight.current=false;setBusy(false);if(recover)void read();}
  }
 }
 useEffect(()=>()=>{
  epoch.current++;client.current.invalidate();inFlight.current=false;
 },[]);
 return {view,busy,pending,error,notice,completed,retry,read,send,revision};
}
