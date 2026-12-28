// An empty, single-use ticket joins the identity lookup to its S01 render.
// No response, credential or study detail is published on the user event.
const pending=new WeakMap();
const path=id=>'/api/research-studies/'+encodeURIComponent(id);
const matches=(viewer,user)=>!!user?.id&&viewer?.accountId===user.id&&Number.isSafeInteger(user.authVersion)&&viewer.authVersion===user.authVersion;
const validRevision=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const read=(url,init,revision)=>fetch(url,{...init,headers:{...init.headers,'X-Study-Overview':revision||'full'}});

export function beginOverviewRead(user,scope){
 if(!scope?.routeKey?.startsWith('/pages/s01/?')||!scope.studyId||scope.scopeStatus==='invalid')return null;
 const ticket=Object.freeze({});
 function fetchImpl(url,init){
  const response=read(url,init);
  pending.set(ticket,{url,route:scope.routeKey,actor:user.accountId,version:user.authVersion,response});
  // A late mount must recheck instead of displaying an old response.
  const discard=()=>pending.delete(ticket);
  response.then(discard,discard);
  return response.then(r=>r.clone());
 }
 return {ticket,fetchImpl};
}

export function overviewFetch(user,route,snapshot,url,init){
 const ticket=user?.overviewTicket,slot=pending.get(ticket);
 if(slot&&slot.route===route&&slot.url===url&&slot.actor===user.id&&slot.version===user.authVersion){
  pending.delete(ticket);
  return slot.response;
 }
 const prior=snapshot?.route===route&&snapshot?.url===url&&matches(snapshot.viewer,user)?snapshot.revision:null;
 return read(url,init,prior);
}

export function verifyOverview(data,user,route,id,previous){
 const {item,viewer,revision,unchanged}=data;
 if(!matches(viewer,user)||!validRevision(revision))throw Error('当前登录身份已变化，请重新核对。');
 if(unchanged===true){
  if(previous?.revision===revision&&previous.url===path(id)&&previous.route===route&&matches(previous.viewer,user))return previous;
  throw Error('未能核对概览版本，请重新读取。');
 }
 if(item?.study?.id!==id||item.study.status!=='active'||item.capabilities?.canRead!==true)throw Error('无法核对当前研究，请重新读取。');
 return {url:path(id),route,viewer,revision,item};
}
