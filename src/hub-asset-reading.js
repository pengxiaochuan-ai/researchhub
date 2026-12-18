// The server decides access. Local deadlines can only shorten an existing read.
const until=value=>value==null?Infinity:Date.parse(value);
export function readingDeadline(entry,readerId){
 if(!entry?.capabilities?.canRead||entry.sourceStatus!=='current'||!['approved','pending'].includes(entry.status))return 0;
 const end=until(entry.expiresAt);
 if(entry.status==='pending'||entry.owner.id===readerId)return end;
 const grants=entry.usageRequests.filter(r=>r.actorId===readerId&&r.status==='approved'&&r.actions?.includes('read'));
 return Math.min(end,Math.max(...grants.map(r=>until(r.expiresAt))));
}

export function watchHubAssetReading({entry,readerId,detail,mask,close}){
 let stopped=false,poll,expiry,timeout,request;
 function cancel(){
  clearTimeout(poll);clearTimeout(expiry);clearTimeout(timeout);
  request?.abort();request=null;
 }
 function stop(){
  stopped=true;cancel();
  document.removeEventListener('visibilitychange',resume);
  document.removeEventListener('freeze',hide);
  document.removeEventListener('resume',resume);
  window.removeEventListener('focus',resume);
  window.removeEventListener('pageshow',resume);
  window.removeEventListener('pagehide',hide);
  window.removeEventListener('offline',offline);
 }
 function finish(latest,error){if(!stopped){stop();close(latest,error);}}
 function hide(){cancel();mask(true);}
 function offline(){finish(null,Error('网络已断开，正文已隐藏。请恢复连接后重新核对。'));}
 function schedule(current){
  const remaining=readingDeadline(current,readerId)-Date.now();
  if(!(remaining>0)){finish(null,Error('阅读授权已到期或无法核实，正文已隐藏。'));return;}
  clearTimeout(expiry);
  if(remaining<=60000)expiry=setTimeout(()=>finish(null,Error('阅读授权已到期，正文已隐藏。')),remaining);
  poll=setTimeout(check,10000);
 }
 function resume(){
  if(document.visibilityState!=='visible'){hide();return;}
  mask(true);
  void check();
 }
 async function check(){
  if(stopped||request)return;
  if(document.visibilityState!=='visible'){hide();return;}
  clearTimeout(poll);
  const current=request=new AbortController();
  timeout=setTimeout(()=>finish(null,Error('暂时无法核对阅读授权，正文已隐藏。')),6000);
  try{
   const latest=await detail(entry.id,{signal:current.signal});
   if(stopped||request!==current)return;
   if(latest.id!==entry.id||latest.assetId!==entry.assetId||latest.version!==entry.version||latest.revision<entry.revision){
    finish(null,Error('成果版本已变化，请重新核对。'));return;
   }
   if(latest.revision!==entry.revision||latest.status!==entry.status||!(readingDeadline(latest,readerId)>Date.now())){
    finish(latest);return;
   }
   mask(false);schedule(latest);
  }catch(error){if(request===current)finish(null,error);}
  finally{if(request===current){clearTimeout(timeout);request=null;}}
 }
 document.addEventListener('visibilitychange',resume);
 document.addEventListener('freeze',hide);
 document.addEventListener('resume',resume);
 window.addEventListener('focus',resume);
 window.addEventListener('pageshow',resume);
 window.addEventListener('pagehide',hide);
 window.addEventListener('offline',offline);
 if(document.visibilityState==='visible')schedule(entry);else hide();
 return stop;
}
