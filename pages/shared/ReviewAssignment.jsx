import React,{useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import {createCaptureClient} from '../../src/formal-capture-session.js';
import {createAssignmentClient} from '../../src/review-assignment-session.js';
import {getPlatformUser} from '../../src/platform-user.js';

const blocked='当前账号无权审核，或本次授权已过期、已撤回。请联系研究负责人。';

export default function ReviewAssignment({route}){
 const [actor,setActor]=useState(getPlatformUser);
 useEffect(()=>{
  document.title='独立审核｜岐研';
  const change=()=>setActor(getPlatformUser());
  window.addEventListener('qiyan:user-change',change);
  change();
  return ()=>window.removeEventListener('qiyan:user-change',change);
 },[]);
 return <main className="platform-main execution-preparation rh-formal-methods"><div className="wf-content ep-content">
  {actor.authenticated&&actor.id&&Number.isSafeInteger(actor.authVersion)?
   <Review key={JSON.stringify([actor.id,actor.authVersion,route.reviewAssignment])} actor={actor} route={route}/>:
   <p role="status">{actor.status==='checking'?'正在核对身份…':'请使用收到审核邀请的账号登录。'}</p>}
 </div></main>;
}

function Review({actor,route}){
 const [state,show]=useState({busy:true}),[comment,edit]=useState(''),submit=useRef(null);
 useEffect(()=>{
  let active=true,busy=false,sequence=0,expiry;
  const transport=createCaptureClient(),url=location.href;
  const current=()=>active&&location.href===url?getPlatformUser():null;
  const client=createAssignmentClient({route,actor,current,request:transport.request});
  function clear(){
   sequence++;busy=false;clearTimeout(expiry);transport.invalidate();
   show({busy:true});
  }
  async function check(decision,opinion){
   if(busy||document.hidden||!active)return;
   busy=true;
   const n=++sequence;
   show({busy:true,signing:!!decision});
   try{
    const item=await (decision?client.sign(decision,opinion):client.inspect());
    if(!active||n!==sequence)return;
    clearTimeout(expiry);
    expiry=setTimeout(()=>{clear();edit('');show({error:blocked});},Math.max(0,Date.parse(item.expiresAt)-Date.now()));
    if(item.status!=='pending')edit('');
    show({item,unconfirmed:decision&&item.status==='pending'});
   }catch(e){
    if(!active||n!==sequence)return;
    const lost=e.identityLost||e.unavailable||[401,403,404,409,410].includes(e.status);
    if(lost)edit('');
    show({error:e.identityLost?'登录身份已变化，请重新核对。':e.status===409?'审核状态或来源已变化，请与研究负责人核对。':lost?blocked:'暂时无法核实审核状态，请重新核对。'});
    if(e.identityLost)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));
   }finally{if(n===sequence)busy=false;}
  }
  const refresh=()=>{if(document.hidden)clear();else void check();};
  submit.current=check;
  window.addEventListener('pagehide',clear);
  window.addEventListener('focus',refresh);
  window.addEventListener('pageshow',refresh);
  window.addEventListener('popstate',refresh);
  document.addEventListener('visibilitychange',refresh);
  refresh();
  return ()=>{
   active=false;submit.current=null;sequence++;clearTimeout(expiry);transport.invalidate();
   window.removeEventListener('pagehide',clear);
   window.removeEventListener('focus',refresh);
   window.removeEventListener('pageshow',refresh);
   window.removeEventListener('popstate',refresh);
   document.removeEventListener('visibilitychange',refresh);
  };
 },[actor.id,actor.authVersion,route.studyId,route.runId,route.reviewAssignment]);
 if(state.busy)return <p role="status">{state.signing?'正在保存并核对审核决定…':'正在核对审核内容…'}</p>;
 if(state.error)return <Card><p className="ep-error" role="alert">{state.error}</p>
  <Button onClick={()=>submit.current?.()}>重新核对审核状态</Button></Card>;
 const {item}=state,kind=item.kind==='run'?'统计结果':'研究报告';
 return <Card title={item.studyTitle}>
  <h3>{kind}审核</h3>
  {item.status!=='pending'&&<p role="status">{item.status==='signed'?'审核决定已保存':'审核已归档'} · {item.decision==='approved'?'通过':'退回修改'}。{item.status==='signed'?'归档前系统将再次核验来源。':''}</p>}
  <div className="fm-preserve">{item.contentMd}</div>
  {item.status==='pending'&&<div className="fm-review">
   {state.unconfirmed&&<p role="alert">尚未查到审核决定，请核对后再提交。</p>}
   <label>审核意见<textarea rows={3} required maxLength={1000} value={comment} onChange={e=>edit(e.target.value)}/></label>
   <p>请在 {new Date(item.expiresAt).toLocaleString('zh-CN')} 前填写意见。提交后不可更改，归档前系统将再次核验来源。</p>
   <div className="ep-actions">
    <Button primary disabled={!comment.trim()} onClick={()=>submit.current?.('approved',comment)}>通过{kind}</Button>
    <Button disabled={!comment.trim()} onClick={()=>submit.current?.('returned',comment)}>退回修改</Button>
   </div>
  </div>}
 </Card>;
}
