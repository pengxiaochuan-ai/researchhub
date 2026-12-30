import {useEffect,useRef,useState} from 'react';
import {agentQuestionError} from '../../src/agent-question.js';
export default function useAgentCommands({client,sessionId,paused,onRefresh}){
 const [view,setView]=useState({items:[],paused:false}),[sending,setSending]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[ensured,setEnsured]=useState(null);
 const epoch=useRef(0),pending=useRef(null),posting=useRef(false),refreshRef=useRef(onRefresh),last=useRef(''),reading=useRef(null),accepted=useRef(null),resolver=useRef(null);
 refreshRef.current=onRefresh;const sid=sessionId??ensured;
 const [retryReady,setRetryReady]=useState(false);
 const [syncError,setSyncError]=useState('');
 const context=useRef(null),refreshedAt=useRef(0);
 const [clarify,setClarify]=useState(null);
 useEffect(()=>{context.current={client,sid,paused};return()=>{context.current=null;};},[client,sid,paused]);
 const denied=reason=>[401,403,404,409].includes(reason.status);
 const readFailed=reason=>{
  if(denied(reason)){
   setError(reason.message);setView({items:[],paused:true,restricted:true});
   void Promise.resolve(refreshRef.current?.()).catch(()=>{});
  }else setSyncError('暂时无法读取会话进度，正在自动核对。已受理的问题不会重复提交。');
 };
 useEffect(()=>{++epoch.current;if(!posting.current&&pending.current)setUncertain(true);return()=>{++epoch.current;};},[client,paused]);
 const sync=async(id,turn)=>{
  const next=await client.get(`/sessions/${id}/commands`,{poll:true});
  if(turn!==epoch.current)return;
  setView({...next,restricted:false});
  // Completed commands move out of items, including fast completions between polls.
  const commands=[...next.items,...(next.recent??[])];
  const found=pending.current&&commands.find(i=>i.requestKey===pending.current.requestKey);
  if(found){const text=pending.current.text;pending.current=null;setUncertain(false);setError('');accepted.current?.({...found,sessionId:id,text});accepted.current=null;}
  const signature=commands.length===0?'':JSON.stringify([id,commands.map(i=>[i.id,i.status,i.version,i.progress])]);
  // Only live reviews have reliable milestones. Keep other queues on their
  // existing refresh path and periodically revalidate unchanged reviews.
  const active=next.items.filter(i=>['queued','processing'].includes(i.status));
  const refreshActive=active.some(i=>!i.progress)||(active.length>0&&Date.now()-refreshedAt.current>=10000);
  if(signature!==last.current||refreshActive){
   // A failed terminal read must stay dirty even when the next queue is identical.
   last.current=null;
   await refreshRef.current?.();
   if(turn!==epoch.current)return;
   last.current=signature;refreshedAt.current=Date.now();
  }
  if(pending.current&&!posting.current)setRetryReady(true);
  setSyncError('');
  return next;
 };
 const read=async(id=sid,afterWrite=false)=>{
  if(!id||paused)return;
  const turn=epoch.current,current=reading.current;
  if(current?.turn===turn&&current.id===id){
   if(!afterWrite)return current.promise;
   // A pre-write snapshot cannot confirm a later write. Queue a fresh GET behind it.
   try{await current.promise;}catch(reason){if(denied(reason))throw reason;}
   if(turn===epoch.current)return read(id);
   return;
  }
  const token={id,turn};
  reading.current=token;
  token.promise=sync(id,turn).catch(reason=>{
   if(turn===epoch.current)readFailed(reason);
   throw reason;
  }).finally(()=>{if(reading.current===token)reading.current=null;});
  return token.promise;
 };
 useEffect(()=>{
  if(paused||!sid)return;let active=true,timer;
  const poll=async()=>{
   try{await read(sid);}catch{/* read reports errors without replaying writes. */}
   if(active)timer=setTimeout(poll,1500);
  };
  void poll();return()=>{active=false;clearTimeout(timer);};
 },[client,sid,paused]);
 const submit=async(text,getSession,onAccepted,networkIntent,studyConditionsOnly=false,guideOnly=false,guideScope)=>{
  if(paused||posting.current)return false;
  const inputError=agentQuestionError(text);if(inputError){setError(inputError);return false;}
  if(pending.current&&pending.current.text!==text.trim()){setError('上一条发送结果尚未确认，请先核对原指令。当前输入已保留。');return false;}
  posting.current=true;setRetryReady(false);setSending(true);setUncertain(false);setError('');setClarify(null);const turn=epoch.current;
  if(!pending.current){pending.current={text:text.trim(),requestKey:'hub-command-'+crypto.randomUUID(),kbIds:[],...guideScope&&{guideScope},...guideOnly&&{platformGuideOnly:true},...studyConditionsOnly&&{studyConditionsOnly:true},networkIntent:{schema:'hub-network-intent.v1',enabled:networkIntent?.enabled===true}};resolver.current=getSession;}accepted.current=onAccepted;
  const operation=pending.current;let target;
  // Loading a new session's materials can pause polling during a write.
  // Only reconcile its response in the original client and session.
  const current=()=>context.current?.client===client&&
   (target?context.current.sid===target||(!context.current.sid&&turn===epoch.current):turn===epoch.current);
  try{
   const id=sid??await resolver.current();if(turn!==epoch.current)return false;if(typeof id!=='string'||!/^[A-Za-z0-9_-]+$/.test(id))throw Object.assign(Error('会话尚未建立，请重新核对。'),{status:409});setEnsured(id);
   target=id;
   const confirmed=await client.post(`/sessions/${id}/commands`,operation);
   if(!current())return false;
   if(pending.current!==operation)return true;
   pending.current=null;setUncertain(false);accepted.current?.({...confirmed,sessionId:id,text:operation.text});accepted.current=null;
   if(!context.current.paused)void read(id,true).catch(()=>{});
   return true;
  }catch(reason){
   if(!current())return false;
   if(pending.current!==operation)return true;
   if(target&&reason.status===422&&reason.code==='HUB_SKILL_CLARIFICATION'){
    pending.current=null;accepted.current=null;resolver.current=null;
    setUncertain(false);setError('');setClarify({client,id:target,message:reason.message});
    return false;
   }
   const unknown=!reason.status||reason.status>=500;
   setUncertain(unknown);
   if(unknown&&target&&turn===epoch.current){
    const result=await read(target,true).catch(()=>null);
    if(pending.current!==operation)return true;
    if(result&&current())setRetryReady(true);
   }
   if(!unknown){pending.current=null;accepted.current=null;resolver.current=null;}
   setError(reason.message);return false;
  }finally{
   posting.current=false;setSending(false);
   if(!target&&pending.current===operation&&context.current?.client===client&&context.current.sid===sid){setUncertain(true);setRetryReady(true);}
  }
 };
 const mutate=async(path,body,method='post',expectedItem)=>{
  if(paused||!sid)return false;const turn=epoch.current;
  try{await client[method](`/sessions/${sid}/commands`+path,body);if(turn!==epoch.current)return false;setError('');await read(sid,true).catch(()=>{});return true;}
  catch(reason){
   if(turn!==epoch.current)return false;
   // A scheduler pause can change the version without changing the user's
   // instruction. Re-read once and retry only that same explicit edit/delete;
   // changed text, dispatched work, unknown results and model tasks never retry.
   if(reason.status===409&&expectedItem){try{
    const fresh=await read(sid,true),item=fresh?.items.find(i=>i.id===expectedItem.id);
    if(turn!==epoch.current)return false;
    if(item&&['waiting','paused'].includes(item.status)&&item.text===expectedItem.text&&item.requestKey===expectedItem.requestKey){
     await client[method](`/sessions/${sid}/commands`+path,{...body,version:item.version});if(turn!==epoch.current)return false;setError('');await read(sid,true).catch(()=>{});return true;
    }
   }catch(next){reason=next;}}
   if(turn===epoch.current)setError(reason.message);return false;
  }
 };
 const clarification=!paused&&!view.restricted&&clarify?.client===client&&clarify?.id===sid?clarify.message:'';
 return{...view,clarification,clearClarification:()=>setClarify(null),sending,error:error||syncError,uncertain,retryReady:retryReady&&!syncError,submit,refresh:()=>read().then(()=>setError('')).catch(()=>{}),
  retryOriginal:()=>pending.current?submit(pending.current.text,resolver.current,accepted.current):Promise.resolve(false),
  edit:(item,text)=>{const error=agentQuestionError(text);if(error){setError(error);return Promise.resolve(false);}return mutate('/'+item.id,{text,version:item.version},'patch',item);},cancel:item=>mutate('/'+item.id+'/cancellation',{version:item.version},'post',item),resume:()=>mutate('/resumption',{}),
 };
}
