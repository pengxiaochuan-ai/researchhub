import AdmissionBoundary from './AdmissionStatus.jsx';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Button} from './Components.jsx';import {createAccountAccessClient} from '../../src/account-session.js';
import './account-access.css';
import '../../src/design-tokens.css';
import './own-profile.css';
import ConfirmDialog from './ConfirmDialog.jsx';
import ResearchIdentityProfile from './ResearchIdentityProfile.jsx';
import {getPlatformUser} from '../../src/platform-user.js';
export default function AccountProfile(){return <AdmissionBoundary profile><AccountProfileContent/></AdmissionBoundary>;}
function AccountProfileContent(){
 const [user,setUser]=useState(getPlatformUser),[checking,setChecking]=useState(getPlatformUser().status==='checking');
 useEffect(()=>{const changed=e=>{const next=e.detail;setChecking(next.status==='checking');if(next.status!=='checking')setUser(next);};window.addEventListener('qiyan:user-change',changed);return()=>window.removeEventListener('qiyan:user-change',changed);},[]);
 if(!user.authenticated||!user.id)return <section className="ls-profile-card wp02-access"><h1>我的账号资料</h1><p>{checking?'正在核对身份…':'请先登录，个人科研资料仅本人可见。'}</p><a href="/pages/p003/?returnTo=%2Fpages%2Fp006%2F%3Fsection%3Dresearch-identity">登录并完善科研资料</a></section>;
 return <>{checking&&<p role="status">正在重新核对服务端身份…</p>}<div hidden={checking}><OwnAccountProfile key={user.id} accountId={user.id}/></div></>;
}
function OwnAccountProfile({accountId}){
 const [confirmReload,setConfirmReload]=useState(false);
 const client=useMemo(()=>createAccountAccessClient({enabled:Boolean(import.meta.env.VITE_AUTH_TENANT_SLUG),accountId}),[accountId]),[profile,setProfile]=useState(null),[name,setName]=useState(''),[notice,setNotice]=useState(null),[busy,setBusy]=useState(false),alive=useRef(true),pending=useRef(false),errorRef=useRef(null),inputRef=useRef(null),key=useRef(crypto.randomUUID()),sequence=useRef(0);
 async function load(){if(pending.current)return;const seq=++sequence.current;pending.current=true;setBusy(true);try{const p=await client.readProfile();if(alive.current&&seq===sequence.current){setProfile(p);setName(p.displayName);setNotice(null);}}catch(e){if(alive.current){setNotice({error:true,text:e.message});if(e.status===401||e.status===403)setProfile(null);}}finally{pending.current=false;if(alive.current)setBusy(false);}}
 useEffect(()=>{alive.current=true;load();return()=>{alive.current=false;sequence.current++;};},[]);
 useEffect(()=>{if(!profile||name===profile.displayName)return;const stop=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',stop);return()=>window.removeEventListener('beforeunload',stop);},[name,profile]);
 useEffect(()=>{if(notice?.error)errorRef.current?.focus();},[notice]);
 async function submit(e){e.preventDefault();if(pending.current||!profile)return;if(!name.trim()||[...name.trim()].length>40){setNotice({error:true,text:'展示名称须为1–40字符。'});inputRef.current?.focus();return;}pending.current=true;setBusy(true);
  try{const result=await client.updateProfile({displayName:name,baseVersion:profile.baseVersion,requestKey:key.current});if(alive.current){setProfile(result);setName(result.displayName);key.current=crypto.randomUUID();setNotice({text:'个人展示名称已保存；不改变角色或研究权限。'});window.dispatchEvent(new Event('qiyan:auth-refresh'));}}
  catch(e){if(alive.current){setNotice({error:true,text:e.message});if(e.status===401||e.status===403)setProfile(null);}}finally{pending.current=false;if(alive.current)setBusy(false);}
 }
 const dirty=Boolean(profile&&name!==profile.displayName);
 return <div className="own-profile wp02-access">
  <header className="own-profile-header">
   <h1>本人资料</h1>
   <a href="/pages/p01/">返回我的工作台</a>
  </header>
  <section className="own-profile-panel" aria-labelledby="account-profile-heading" aria-busy={busy}>
   <h2 id="account-profile-heading">账号资料</h2>
   {profile?<form noValidate onSubmit={submit}>
    <div className="own-profile-fields">
     <dl><dt>登录账号</dt><dd>{profile.username}</dd></dl>
     <dl><dt>账号角色</dt><dd>{profile.isTenantAdmin?'租户管理员':'非管理员'}</dd></dl>
     <label htmlFor="wp02-profile-name">展示名称
      <input id="wp02-profile-name" ref={inputRef} value={name} onChange={e=>{setName(e.target.value);setNotice(null);}} maxLength={40} autoComplete="name" disabled={busy}/>
     </label>
     <dl><dt>找回密码邮箱</dt><dd>{profile.emailVerified?<>{profile.email}（已验证）</>:'暂无已验证邮箱。需要找回密码时，请联系管理员。'}</dd></dl>
    </div>
    <div className="own-profile-actions">
     <Button type="submit" className="ls-primary" loading={busy} disabled={!dirty}>保存展示名称</Button>
     <Button className="ls-secondary" disabled={busy} onClick={()=>dirty?setConfirmReload(true):void load()}>重新加载本人资料</Button>
    </div>
   </form>:<>
    <p role="status">{busy?'正在核对本人资料…':'暂时无法显示本人账号资料。'}</p>
    {!busy&&<Button className="ls-secondary" onClick={()=>void load()}>重新加载本人资料</Button>}
   </>}
   {notice&&<p tabIndex={-1} ref={errorRef} className={notice.error?'wp02-error':'own-profile-status'} role={notice.error?'alert':'status'}>{notice.text}</p>}
   {confirmReload&&<ConfirmDialog title="重新加载本人资料？" confirmLabel="重新加载" onCancel={()=>setConfirmReload(false)} onConfirm={()=>{setConfirmReload(false);void load();}}>
    <p>未保存的展示名称会丢失。</p>
   </ConfirmDialog>}
  </section>
  <ResearchIdentityProfile/>
 </div>;
}
