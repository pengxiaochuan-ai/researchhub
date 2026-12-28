import React,{createContext,useContext,useEffect,useReducer,useRef,useState} from 'react';
import {RefreshCw} from 'lucide-react';
import {createHubBillingClient} from '../../src/hub-billing-session.js';
import {personalQuota,quotaWarning,showTokens} from '../../src/personal-token-quota.js';
import './personal-token-quota.css';

const QuotaContext=createContext(null);

// One reader per authenticated workspace. Switching conversations does not
// create a new quota request. The parent is keyed by actor and auth revision.
export function PersonalQuotaProvider({user,paused,children}){
 const [revision,refresh]=useReducer(x=>x+1,0);
 const [result,setResult]=useState(null);
 const {tenantId,accountId,authVersion}=user??{};
 useEffect(()=>{
  if(paused||!accountId){setResult(null);return;}
  let active=true,midnight;
  const api=createHubBillingClient();
  const timer=setTimeout(async()=>{
   try{
    const data=personalQuota(await api.personal(),{tenantId,accountId,authVersion});
    if(!active)return;
    setResult({revision,data});
    if(data?.limit!=null)midnight=setTimeout(refresh,86400000-(Date.now()+8*3600000)%86400000);
   }catch{if(active)setResult({revision,data:null});}
  },180);
  return ()=>{active=false;clearTimeout(timer);clearTimeout(midnight);api.invalidate();};
 },[tenantId,accountId,authVersion,paused,revision]);
 const data=!paused&&result?.revision===revision?result.data:undefined;
 return <QuotaContext.Provider value={{data,refresh,paused}}>{children}</QuotaContext.Provider>;
}

export function usePersonalWarning(quota){
 const data=useContext(QuotaContext)?.data;
 return data?quotaWarning(data,quota?.requiredTokens):'';
}

export function PersonalTokenQuota({quota,commands,running}){
 const message=usePersonalWarning(quota);
 const value=useContext(QuotaContext);
 const refresh=value?.refresh;
 const busy=Boolean(running||commands?.sending||commands?.items.some(i=>['queued','processing'].includes(i.status)));
 const previous=useRef(busy);
 useEffect(()=>{
  if(previous.current!==busy)refresh?.();
  previous.current=busy;
 },[busy,refresh]);
 if(!value||value.paused)return null;
 const {data}=value;
 const warning=!quota?.blocked&&message;
 return <div className="personal-token-quota" role="status" aria-live="polite">
  {data?<><span>本人可用 <strong>{showTokens(data.available)}</strong> Token</span>
   <span>每日上限 {data.limit===null?'未设置':showTokens(data.limit)}</span>
   {data.reserved!=='0'&&<span>已预留 {showTokens(data.reserved)}</span>}</>:
   <span>{data===null?'暂时无法获取本人额度':'正在核对本人额度…'}</span>}
  {data!==undefined&&<button type="button" aria-label="刷新本人额度" title="刷新本人额度" onClick={()=>{
   if(quota?.blocked)window.dispatchEvent(new Event('qiyan:auth-refresh'));
   else refresh();
  }}><RefreshCw size={15} aria-hidden="true"/>{!data&&'重试'}</button>}
  {warning&&<span className="personal-token-warning">{warning}</span>}
 </div>;
}
