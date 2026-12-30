import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {useDirectoryIdentity} from './DirectoryState.jsx';
import {createGovernanceSystemClient} from '../../src/governance-system-session.js';
const configuration={configured:'已配置',missing:'未配置',unknown:'待核实'};
const labels={account:'账号登录',email:'注册与找回邮件',parser:'文档解析',vector:'向量检索',ai:'科研 AI'};
const scopes={account:'当前会话',email:'服务连接',parser:'服务响应',vector:'服务响应',ai:'模型目录'};
const checks={passed:'正常',failed:'异常',unknown:'无法核验'};
const reasons={stale:'结果已过期',timeout:'连接超时',connection:'连接失败',denied:'访问被拒绝',invalid:'响应无法识别',unavailable:'暂不支持检查',unhealthy:'服务未就绪',mismatch:'模型配置不匹配'};
const date=v=>new Date(v).toLocaleString('zh-CN',{hour12:false,month:'2-digit',day:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
function summary(s){
 if(s.configuration==='missing')return '未启用';
 const label=checks[s.check.status];
 return Object.hasOwn(reasons,s.check.reason)?label+' · '+reasons[s.check.reason]:label;
}

export default function GovernanceServiceStatus({refreshVersion=0}){
 const identity=useDirectoryIdentity(),client=useMemo(()=>createGovernanceSystemClient(),[]),request=useRef(null);
 const [result,setResult]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[cooldown,setCooldown]=useState(0);
 const available=!identity.checking&&!identity.unavailable&&identity.user.authenticated;
 const data=available&&result?.identityKey===identity.identityKey?result.data:null;
 useEffect(()=>{
  setResult(null);setError('');setLoading(false);setCooldown(0);
  if(!available)return;
  let active=true,pending=false,timer,blockedUntil=0,denied=false,epoch=0;
  const tick=()=>{
   const seconds=Math.max(0,Math.ceil((blockedUntil-Date.now())/1000));
   setCooldown(seconds);
   if(seconds===0)clearInterval(timer);
  };
  async function load(refresh=false,retry=false){
   if(!active||pending||denied&&!retry||document.hidden||refresh&&Date.now()<blockedUntil)return;
   const id=++epoch;pending=true;setLoading(true);setError('');
   try{
    const value=await client.status({refresh});
    if(!active||epoch!==id)return;
    denied=false;setResult({identityKey:identity.identityKey,data:value});
    clearInterval(timer);
    blockedUntil=Date.now()+(Number.isInteger(value.retryAfterMs)?Math.min(value.retryAfterMs,15000):0);
    timer=setInterval(tick,1000);tick();
   }catch(e){
    if(!active||epoch!==id||e.name==='AbortError')return;
    denied=e.status===401||e.status===403;
    setResult(null);setError(e.message);
   }finally{
    if(active&&epoch===id){pending=false;setLoading(false);}
   }
  }
  request.current=load;
  const visible=()=>{
   if(!document.hidden){void load();return;}
   epoch++;pending=false;client.invalidate();clearInterval(timer);setLoading(false);setCooldown(0);setResult(null);
  };
  const interval=setInterval(()=>void load(),60000);
  document.addEventListener('visibilitychange',visible);
  void load();
  return()=>{
   active=false;request.current=null;client.invalidate();
   clearInterval(interval);clearInterval(timer);document.removeEventListener('visibilitychange',visible);
  };
 },[identity.identityKey,available,client,refreshVersion]);
 return <section className="hub-service-status" aria-label="服务状态">
  <div className="hub-token-toolbar"><h3>服务状态</h3>
   {available&&!error&&<Button loading={loading} busyLabel="检查中…" disabled={cooldown>0} onClick={()=>request.current?.(true)}>{cooldown>0?'立即检查（'+cooldown+' 秒）':'立即检查'}</Button>}
  </div>
  <p>本页每分钟更新。仅检查所列环节，不发送邮件或生成回答。</p>
  {identity.unavailable?<p role="status">身份暂时无法核对，请稍后重试。</p>:identity.checking?<p role="status">正在核对身份…</p>:null}
  {available&&error&&<p role="alert">{error} <Button onClick={()=>request.current?.(false,true)}>重试</Button></p>}
  {data&&<div className="hub-token-table-wrap"><table>
   <thead><tr><th>服务</th><th>配置</th><th>检查结果</th><th>检查时间</th></tr></thead>
   <tbody>{data.services.map(s=><tr key={s.key}>
    <th scope="row">{labels[s.key]}<div className="hub-service-observed">{s.key==='email'&&s.check.reason==='capture'?'本机测试邮箱':scopes[s.key]}</div></th>
    <td>{configuration[s.configuration]}</td><td data-check={s.check.status}>{summary(s)}</td>
    <td>{s.check.checkedAt?<time dateTime={s.check.checkedAt}>{date(s.check.checkedAt)}</time>:'—'}</td>
   </tr>)}</tbody>
  </table></div>}
 </section>;
}
