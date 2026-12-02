export function hubShareUrl(href) {
 const current=new URL(href),url=new URL('/pages/h01/',current.origin),key=current.searchParams.get('hubKey')||'lingshu-xinyu';
 if(!/^[a-z0-9-]{1,64}$/.test(key))throw Error('HUB_KEY_INVALID');
 url.searchParams.set('hubKey',key);
 const section=current.searchParams.get('section');if(['assets','updates'].includes(section))url.searchParams.set('section',section);
 return url.href;
}
const identityKey=p=>p?`${p.tenantId}:${p.accountId}:${p.authVersion}`:null;
export function createHubFollowAction({identity,request,changed}) {
 let generation=0,state={kind:'checking'},writing=false,refreshPending=false,disposed=false;
 const emit=value=>{state=value;changed(value);};
 async function refresh(){if(disposed)return;if(writing){refreshPending=true;return;}const token=++generation;emit({kind:'checking'});
  try{const person=await identity();if(token!==generation)return;if(!person){emit({kind:'anonymous'});return;}
   const result=await request('GET'),after=await identity();if(token!==generation)return;
   if(identityKey(person)!==identityKey(after)){emit({kind:'error',message:'身份已变化，请重新核对关注状态。'});return;}
   if(typeof result?.followed!=='boolean')throw Error('INVALID');emit({kind:'ready',followed:result.followed,identity:identityKey(person)});
  }catch{if(token===generation)emit({kind:'error',message:'关注状态暂时无法读取，请重试核对。'});}
 }
 async function toggle(){if(disposed||writing)return;if(state.kind!=='ready')return refresh();const before=state;writing=true;const token=++generation;emit({kind:'saving'});
  try{const person=await identity();if(token!==generation)return;if(identityKey(person)!==before.identity){emit({kind:'error',message:'身份已变化，请重新核对关注状态。'});return;}
   let result;try{result=await request('PUT',!before.followed);}catch{if(token!==generation)return;emit({kind:'unknown',message:'关注结果尚未确认，请核对状态后继续。'});return;}
   const after=await identity();if(token!==generation)return;if(identityKey(after)!==before.identity){emit({kind:'error',message:'身份已变化，请重新核对关注状态。'});return;}
   if(typeof result?.followed!=='boolean'){emit({kind:'unknown',message:'关注结果尚未确认，请核对状态后继续。'});return;}
   emit({kind:'ready',followed:result.followed,identity:before.identity,message:result.followed?'已关注此领域。':'已取消关注此领域。'});
  }catch{if(token===generation)emit({kind:'error',message:'身份暂时无法核对，请重试。'});}finally{writing=false;if(refreshPending){refreshPending=false;void refresh();}}
 }
 return{refresh,toggle,dispose(){disposed=true;generation++;refreshPending=false;},getState:()=>state};
}
export function createHubFollowRequest(hubRequest,key,makeSignal=ms=>AbortSignal.timeout(ms)) {
 return(method,followed)=>hubRequest('/'+encodeURIComponent(key)+'/follow',{method,signal:makeSignal(20000),...(method==='PUT'?{body:JSON.stringify({followed})}:{})});
}
export function reattachHubHeader(context,main) {
 if(context.isConnected)return 'connected';
 if(!main)return 'waiting';
 if(main.querySelector(':scope > .qiyan-page-context'))return 'superseded';
 main.prepend(context);return 'attached';
}
export function mountHubHeaderActions(context,{auth,hubRequest,href=location.href}) {
 const actions=context.querySelector('.qiyan-page-actions');if(!actions)return;
 const key=new URL(href).searchParams.get('hubKey')||'lingshu-xinyu';
 const follow=document.createElement('button'),share=document.createElement('button'),status=document.createElement('span');
 follow.type=share.type='button';share.textContent='分享';status.setAttribute('role','status');status.style.cssText='font-size:14px;line-height:22px;max-width:320px;overflow-wrap:anywhere';actions.replaceChildren(follow,share,status);
 let shareNotice='';const announceShare=message=>{shareNotice=message;status.textContent=message;};
 const model=createHubFollowAction({identity:()=>auth.me(),request:createHubFollowRequest(hubRequest,key),changed:s=>{
  if(!context.isConnected)return;follow.disabled=['checking','saving'].includes(s.kind);follow.textContent=s.kind==='ready'?(s.followed?'取消关注':'关注'):s.kind==='checking'?'正在核对关注':s.kind==='saving'?'正在保存':s.kind==='anonymous'?'登录后关注':'核对关注状态';
  if(s.kind==='ready')follow.setAttribute('aria-pressed',String(s.followed));else follow.removeAttribute('aria-pressed');status.textContent=s.message||shareNotice;
 }});
 follow.addEventListener('click',()=>{shareNotice='';if(model.getState().kind==='anonymous'){const next=new URL('/pages/p003/',location.origin);next.searchParams.set('returnTo',new URL(href).pathname+new URL(href).search);location.assign(next.href);}else void model.toggle();});
 share.addEventListener('click',async()=>{let url;try{url=hubShareUrl(href);}catch{announceShare('当前领域链接无效，请从领域目录重新进入。');return;}share.disabled=true;try{await navigator.clipboard.writeText(url);announceShare('链接已复制；接收者仍按自己的权限查看。');}catch{
  announceShare('无法自动复制，请选择下方链接手动复制。');let input=actions.querySelector('input');if(!input){input=document.createElement('input');input.readOnly=true;input.setAttribute('aria-label','当前领域分享链接');input.style.cssText='width:100%;font-size:14px';actions.append(input);}input.value=url;input.focus();input.select();
 }finally{share.disabled=false;}});
 const focus=()=>void model.refresh(),visible=()=>{if(!document.hidden)void model.refresh();};window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);
 const cleanup=()=>{observer.disconnect();model.dispose();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);};
 const observer=new MutationObserver(()=>{if(context.isConnected)return;const current=new URL(location.href);if(current.pathname!=='/pages/h01/'||(current.searchParams.get('hubKey')||'lingshu-xinyu')!==key){cleanup();return;}const result=reattachHubHeader(context,document.querySelector('#root > main, #root > .platform-app > main'));if(result==='superseded')cleanup();else if(result==='attached')void model.refresh();});observer.observe(document.body,{childList:true,subtree:true});void model.refresh();
 return model;
}
