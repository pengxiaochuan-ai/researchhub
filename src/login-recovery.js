const uncertain=new Set(['AUTH_NETWORK','AUTH_TIMEOUT','AUTH_UNAVAILABLE','AUTH_RESPONSE_INVALID']);
export const loginInitial={user:null,busy:'',notice:'',error:false,recheck:false,recovered:false};

// The background read may be displaced by typing. Explicit actions are exclusive.
// Only a confirmed POST can proceed directly to admission.
export function createLoginFlow({client,admission,publish,enter,changed,clearPassword}){
 let state=loginInitial,active;
 function update(fields){state={...state,...fields};publish(state);}
 function cancel(){active?.abort();active=null;}
 async function run(action,operation){
  if(state.busy)return;
  cancel();
  const controller=new AbortController(),{signal}=controller;
  active=controller;
  update({busy:action,notice:'',error:false,recheck:false});
  try{await operation(signal);}
  catch(error){if(!signal.aborted)update({notice:error.message,error:true});}
  finally{if(!signal.aborted){active=null;update({busy:''});}}
 }
 async function check(signal,initial=false){
  let user;
  try{user=await client.me({signal});}
  catch{
   if(!signal.aborted)update({user:null,notice:'暂时无法核对登录状态，请检查连接后重新核对。',error:true,recheck:true});
   return;
  }
  if(signal.aborted)return;
  update({user,recovered:!!user&&!initial,notice:initial?'':user
   ?'已核对当前浏览器的登录账号。请确认是本人要使用的账号，再继续进入。'
   :'当前浏览器未登录，请重新登录。'});
 }
 async function proceed(user,signal){
  let result;
  try{result=await admission.self({signal});}
  catch(error){
   if(signal.aborted)return;
   if(error.status===401)return check(signal);
   update({notice:'暂时无法核对加入状态，请点击“继续进入”重试。',error:true});
   return;
  }
  if(signal.aborted)return;
  if(result.accountId!==user.accountId)return check(signal);
  if(state.recovered)changed();
  enter(user,result);
 }
 return {
  initial:()=>run('',signal=>check(signal,true)),
  edit(){if(!state.busy)cancel();},
  cancel,
  recheck:()=>run('refresh',signal=>check(signal)),
  login:credentials=>run('login',async signal=>{
   let profile;
   try{profile=await client.login(credentials);}
   catch(error){
    if(signal.aborted||!uncertain.has(error.code))throw error;
    clearPassword();
    update({busy:'refresh',notice:'登录响应中断，正在核对当前账号…'});
    return check(signal);
   }
   if(signal.aborted)return;
   clearPassword();
   changed();
   update({user:profile,recovered:false});
   await proceed(profile,signal);
  }),
  proceed:()=>state.user&&run('continue',signal=>proceed(state.user,signal)),
  logout:()=>run('logout',async signal=>{
   await client.logout();
   if(signal.aborted)return;
   changed();
   update({user:null,recovered:false,notice:'已退出登录。'});
  })
 };
}

// Standalone sign-in pages need not have mounted the platform shell.
export function notifyLoginChanged(target=window,Channel=globalThis.BroadcastChannel){
 let channel,broadcasted=false;
 try{
  if(Channel){
   channel=new Channel('researchhub-auth');
   channel.postMessage({type:'changed'});
   broadcasted=true;
  }
 }catch{/* The original page also checks on focus and supports manual refresh. */}
 finally{channel?.close();}
 target.dispatchEvent(new CustomEvent('qiyan:auth-changed',{detail:{broadcasted}}));
}
