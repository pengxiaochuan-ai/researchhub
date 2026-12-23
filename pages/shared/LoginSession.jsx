import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createAuthClient } from '../../src/auth-session.js';
import {createLoginFlow,loginInitial} from '../../src/login-recovery.js';
import './login-session.css';
import {createAdmissionClient,ADMISSION_PAGE} from '../../src/admission-session.js';
import {safeAuthenticatedReturnTo} from '../../src/route-context.js';

export default function LoginSession({ returnTo = '/pages/p01/' }) {
  const client = useMemo(() => createAuthClient({ tenantSlug: import.meta.env.VITE_AUTH_TENANT_SLUG }), []);
  const admission=useMemo(()=>createAdmissionClient(),[]);
  const [{user,busy,notice,error,recheck,recovered},setState]=useState(loginInitial);
  const password=useRef(null),errorRef=useRef(null);
  const flow=useMemo(()=>createLoginFlow({
    client,admission,publish:setState,
    clearPassword(){if(password.current)password.current.value='';},
    changed(){
      try{sessionStorage.removeItem('lingshu-demo-mode');}catch{}
      window.dispatchEvent(new Event('qiyan:auth-changed'));
    },
    enter(profile,state){
      const safeTarget=safeAuthenticatedReturnTo(returnTo),target=safeTarget===ADMISSION_PAGE?'/pages/p01/':safeTarget;
      if(state.status==='approved')window.location.assign(target);
      else{sessionStorage.setItem('rh-admission-return',JSON.stringify({actor:profile.accountId,authVersion:profile.authVersion,target}));window.location.assign(ADMISSION_PAGE);}
    }
  }),[client,admission,returnTo]);
  useEffect(()=>{
    if(client.configured)void flow.initial();
    return flow.cancel;
  },[client,flow]);
  useEffect(()=>{if(error)errorRef.current?.focus();},[error,notice]);

  function submit(event) {
    event.preventDefault();
    if(busy)return;
    const values=new FormData(event.currentTarget);
    void flow.login({username:values.get('email'),password:values.get('password')});
  }
  return <div className="ls-auth-session" aria-busy={Boolean(busy)}>
    <h2>{recovered&&user ? '请确认当前账号' : user ? '已登录灵枢心域' : '登录灵枢心域'}</h2>
    <p>{user ? (user.displayName || user.username) : '继续你的研究与学术协作。'}</p>
    {!user&&<div className="ls-mode-note">{client.configured ? "研究访问权限以当前账号授权为准" : "登录暂不可用，请稍后重试。"}</div>}
    {user ? <>
      {user.displayName&&user.displayName!==user.username&&<p className="ls-small">{user.username}</p>}
      <div className="ls-session-actions">
        <button className="ls-primary" type="button" disabled={Boolean(busy)} onClick={flow.proceed}>{busy==='continue'?'正在进入…':'继续进入'}</button>
        <button className="ls-secondary" type="button" disabled={Boolean(busy)} onClick={flow.logout}>{busy === 'logout' ? '正在退出登录…' : '退出登录'}</button>
      </div>
    </> : <form onInput={flow.edit} onSubmit={submit} aria-busy={Boolean(busy)}>
      <label>邮箱<input type="email" name="email" autoComplete="username" required placeholder="name@institution.org" disabled={Boolean(busy)} /></label>
      <label>密码<input ref={password} type="password" name="password" autoComplete="current-password" required minLength={1} maxLength={64} disabled={Boolean(busy)} /></label>
      <button className="ls-primary" type="submit" disabled={Boolean(busy)}>{busy === 'login' ? '正在登录…' : busy === 'refresh' ? '正在检查登录状态…' : '登录'}</button>
    </form>}
    {notice&&<p className="ls-feedback" ref={errorRef} tabIndex={-1} role={error ? 'alert' : 'status'}>{notice}</p>}
    {recheck&&<button type="button" className="ls-secondary" onClick={flow.recheck} disabled={Boolean(busy)}>重新核对登录状态</button>}
    {!user&&<div className="ls-auth-links"><a href="/pages/p004/">新用户注册</a><a href="/pages/p005/">找回密码</a><a href="/pages/p008/">需要帮助</a></div>}
  </div>;
}
