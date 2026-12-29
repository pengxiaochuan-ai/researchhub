import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {getPlatformUser} from '../../src/platform-user.js';
import {deletable,deletionOperation,deletionProof,readDeletion} from '../../src/project-deletion.js';

function actor(){
 const user=getPlatformUser();
 return user.authenticated&&user.id&&Number.isSafeInteger(user.authVersion)?JSON.stringify([user.id,user.authVersion]):null;
}
export function useProjectCleanup(directory){
 const [selected,select]=useState(null),[busy,setBusy]=useState(false),[pending,setPending]=useState(null);
 const [notice,setNotice]=useState(''),[error,setError]=useState('');
 const epoch=useRef(0),running=useRef(false),identity=actor();
 const storageKey='rh-project-delete:'+identity;
 const current=selected&&directory.items.find(i=>i.intentId===selected.item.intentId);
 const same=deletable(current)&&current.version===selected.item.version&&current.title===selected.item.title;
 function close(){select(null);}
 function clear(){
  epoch.current++;running.current=false;setBusy(false);setPending(null);setError('');setNotice('');close();
 }
 useEffect(()=>{
  clear();
  if(identity){
   try{
    const record=JSON.parse(sessionStorage.getItem(storageKey)||'null');
    if(record){setPending(record);void run(record);}
   }catch{setError('无法读取上次删除记录，请核对目录。');}
  }
  return ()=>{epoch.current++;running.current=false;};
 },[identity]);
 useEffect(()=>{
  if(selected&&!busy&&(!same||directory.kind!=='ready')){
   close();setError('课题或访问权限已变化，请重新核对。');
  }
 },[selected,busy,same,directory.kind]);
 async function preview(item,trigger){
  if(!identity||actor()!==identity||running.current||pending)return;
  setNotice('');setError('');
  const selection={item,trigger};
  select(selection);
  const update=patch=>{
   if(actor()===identity)select(value=>value===selection?{...value,...patch}:value);
  };
  try{
   const data=await directory.request('/research-projects/'+item.intentId+'/delete-preview');
   if(data?.intentId===item.intentId&&data.version===item.version)update({ready:true});
   else update({reason:'课题已变化，请重新读取目录。'});
  }catch(e){
   update({reason:e.code==='RESEARCH_PROJECT_IN_USE'?'课题已关联成员、研究资料或审核记录，不能删除。':'暂时无法核对课题，请稍后重试。'});
  }
 }
 async function run(previous){
  if(running.current||!identity||actor()!==identity||!previous&&(!same||!selected?.ready||directory.refreshing))return;
  const token=++epoch.current,live=()=>token===epoch.current&&actor()===identity;
  const version=getPlatformUser().authVersion;
  running.current=true;setBusy(true);setError('');setNotice('');
  let op=previous,result;
  try{
   if(!op){
    const next=await deletionOperation(current);
    if(!live())return;
    sessionStorage.setItem(storageKey,JSON.stringify(next));
    op=next;setPending(op);
    try{
     result=await directory.request('/research-projects/'+op.intentId+'/delete',{method:'POST',body:{expectedVersion:op.expectedVersion,requestKey:op.requestKey}});
    }catch(e){
     if(!live())return;
     if(!e.unknown&&![408,429].includes(e.status)){
      sessionStorage.removeItem(storageKey);setPending(null);directory.retry();
      setError(e.code==='RESEARCH_PROJECT_IN_USE'?'课题已有研究记录，不能删除。':e.status===409?'课题已更新，请核对最新内容后再操作。':e.message);
      return;
     }
    }
   }
   if(!live())return;
   if(!deletionProof(result,op,version))result=await readDeletion(directory.request,op);
   if(!live())return;
   if(!deletionProof(result,op,version))throw Error();
   sessionStorage.removeItem(storageKey);setPending(null);
   setNotice('课题已删除。');directory.retry();
   document.getElementById('research-project-search')?.focus({preventScroll:true});
  }catch(e){
   if(!live())return;
   if(op&&e.status===404&&e.code!=='RESEARCH_NOT_FOUND'){
    sessionStorage.removeItem(storageKey);setPending(null);directory.retry();
    setError('尚未查到删除记录，请先核对最新目录。');
   }else setError(op?'暂时无法核对删除结果，请勿重复操作。':'无法保存操作记录，未提交删除。请允许浏览器使用会话存储。');
  }finally{
   if(live()){running.current=false;setBusy(false);close();}
  }
 }
 const action=item=>deletable(item)&&identity&&<Button className="rh-delete-project" disabled={busy||!!pending||directory.refreshing}
  onClick={e=>void preview(item,e.currentTarget)}>删除课题</Button>;
 const feedback=<>
  {notice&&<p role="status">{notice}</p>}
  {error&&<p role="alert">{error}</p>}
  {pending&&!selected&&<Button disabled={busy} onClick={()=>void run(pending)}>{busy?'正在核对删除结果…':'核对删除结果'}</Button>}
  {selected&&identity&&<ConfirmDialog title={selected.reason?'无法删除课题':'删除这个课题？'} busy={busy}
    acknowledgeOnly={!!selected.reason} danger={!selected.reason}
    confirmLabel={selected.reason?'知道了':'删除课题'}
    confirmDisabled={!selected.reason&&(!same||!selected.ready||directory.refreshing)}
    returnFocus={selected.trigger} onCancel={close} onConfirm={selected.reason?close:()=>void run()}>
   <p className="rh-cleanup-title">{selected.item.title}</p>
   {selected.item.studyGroupName&&<p>研究组 · {selected.item.studyGroupName}</p>}
   {selected.ready?<p>课题及关联草稿将从工作台和目录移除，成员无法再打开。不能自行恢复。</p>
     :<p role="status">{selected.reason||'正在核对课题能否删除…'}</p>}
  </ConfirmDialog>}
 </>;
 return {action,feedback};
}
