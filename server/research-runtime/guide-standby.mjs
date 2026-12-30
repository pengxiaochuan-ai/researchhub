import {createHash} from 'node:crypto';
import {prepareReviewSynthesis} from '../ai-agent/opencode-synthesis.mjs';

function owner(user,session){
 const fields=[user.tenantId,user.accountId,user.authVersion,user.role,user.studyGroupId,user.researchProjectId,session];
 if(!user.tenantId||!user.accountId||!session||!Number.isSafeInteger(user.authVersion)||!['tenant_admin','researcher'].includes(user.role))return;
 return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

// One empty child for the Hub runtime. Never reuse a child after a prompt,
// and never retain an actor, request text, provider callback or session data.
export function guideStandby({tenantId,instruction,prepare=prepareReviewSynthesis,now=Date.now,
 memory=()=>process.availableMemory?.(),ttl=90000}){
 let slot,next=0;
 function discard(item){
  if(slot!==item||item.busy)return;
  item.busy=true;clearTimeout(item.timer);
  item.stop.abort();
  void item.prepared.close().catch(()=>{}).finally(()=>{if(slot===item)slot=null;});
 }
 function warm(user,session){
  if(slot||user.tenantId!==tenantId||now()<next)return;
  const key=owner(user,session);
  if(!key||!(memory()>=1536*1024*1024))return;
  const stop=new AbortController();
  const item={key,stop,until:now()+ttl};
  next=now()+30000;
  item.prepared=prepare({tenantId,instruction,signal:stop.signal,timeoutMs:25000,
   authorize:async()=>!stop.signal.aborted&&(!item.authorize||await item.authorize())});
  slot=item;
  item.timer=setTimeout(()=>discard(item),ttl);
  item.timer.unref();
  void item.prepared.settled.then(()=>discard(item));
 }
 function take(user,session){
  const item=slot;
  if(!item||item.busy||owner(user,session)!==item.key)return;
  if(item.until<=now()){discard(item);return;}
  item.busy=true;clearTimeout(item.timer);
  return async({instruction:expected,text,providerCall,authorize,signal})=>{
   const abort=()=>item.stop.abort();
   try{
    signal.throwIfAborted();
    signal.addEventListener('abort',abort,{once:true});
    item.authorize=authorize;
    return await item.prepared.send({instruction:expected,text,providerCall});
   }finally{
    signal.removeEventListener('abort',abort);
    await item.prepared.close();
    if(slot===item)slot=null;
   }
  };
 }
 return {warm,take};
}
