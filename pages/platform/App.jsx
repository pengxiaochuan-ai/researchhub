import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import PublicLayout from '../shared/PublicLayout.jsx';
import LoginResearchVisual from '../shared/LoginResearchVisual.jsx';
import {Button} from '../shared/Components.jsx';
import ConfirmDialog from '../shared/ConfirmDialog.jsx';
import {createTokenManagementHeader} from '../../src/platform-header.js';
import {createTokenManagementShell} from '../../src/platform-shell.js';
import {encode,login,request,root,useRead} from './api.js';
import {Load,Overview,Detail} from './Tenants.jsx';
import {Ledger} from './Ledger.jsx';
import {Operations} from './Operations.jsx';
import './platform.css';

function Login({onLogin}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError('');
    try {
      const user = await request('/login',body);
      form.reset();
      onLogin(user);
    } catch (e) {
      setError(e.message);
      form.elements.code.value='';
      form.elements.code.focus();
    } finally { setBusy(false); }
  }
  return <div className="pt-login"><PublicLayout page="p003">
    <div className="ls-auth-grid"><LoginResearchVisual/>
      <section className="ls-auth-card">
        <h2>平台管理员登录</h2>
        <p>仅供已获授权的平台管理员使用。</p>
        <form onSubmit={submit}>
          <label>管理员账号<input name="account" autoComplete="username" maxLength="160" required/></label>
          <label>密码<input type="password" name="password" autoComplete="current-password" maxLength="256" required/></label>
          <label>动态验证码<input name="code" autoComplete="one-time-code" inputMode="numeric" required pattern="[0-9]{6}" maxLength="6" placeholder="输入身份验证器中的 6 位数字"/></label>
          {error && <p className="pt-error" role="alert">{error}</p>}
          <Button type="submit" primary className="ls-primary" disabled={busy}>{busy?'正在验证…':'登录平台管理后台'}</Button>
        </form>
      </section>
    </div>
  </PublicLayout></div>;
}

function readView() {
  const path = location.pathname.replace(/\/?$/, '/');
  if(path===login || path===root) return {tab:0};
  const tenant = new URLSearchParams(location.search).get('tenantId') || '';
  if (path===root+'records/') return {tab:2,tenant};
  if (path===root+'reconciliation/') return {tab:1,tenant};
  const match = path.match(/^\/platform\/tokens\/tenants\/([\w-]+)\/$/);
  return match ? {tab:0,tenant:match[1]} : {invalid:true,tab:0};
}

function Shell({user,view,pending,go,onLogout,children}) {
  const top=useRef(null), side=useRef(null), heading=useRef(null), main=useRef(null);
  const [menu,setMenu]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useLayoutEffect(() => {
    document.body.dataset.platformHeader='true';
    document.body.dataset.platformPage='platform-tokens';
    const onSelect=tab=>go(tab,tab?view.tenant:'');
    const {context,sidebar}=createTokenManagementShell({
      pending,onSelect,active:view.tab,detail:!view.tab&&view.tenant,
    });
    top.current.replaceChildren(createTokenManagementHeader({
      name:user.name,pending,onHome:()=>go(0),onSearch:()=>go(0,'',true),
      onPending:()=>onSelect(1),onUser:event=>setMenu(event.currentTarget)
    }));
    side.current.replaceChildren(sidebar);
    heading.current.replaceChildren(context);
    return () => {
      delete document.body.dataset.platformHeader;
      delete document.body.dataset.platformPage;
    };
  },[view,pending,user]);
  useLayoutEffect(()=>{main.current.scrollTop=0;},[view]);
  async function logout() {
    setBusy(true);
    try {await request('/logout',{});onLogout();}
    catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  return <div className="pt-app platform-app">
    <div ref={top}/><div ref={side}/>
    <main className="platform-main" ref={main}>
      <div ref={heading}/>
      <div className="pt-content">{children}</div>
    </main>
    {menu&&<ConfirmDialog title={user.name} returnFocus={menu} onCancel={()=>setMenu(null)}
      busy={busy} onConfirm={logout} confirmLabel="退出登录" cancelLabel="返回" danger={false}>
      <p>平台管理员</p>
      {error&&<p role="alert" className="pt-error">{error}</p>}
    </ConfirmDialog>}
  </div>;
}

function Workspace({user,onLogout}) {
  const [view,setView]=useState(readView);
  const [version,setVersion]=useState(0);
  const [action,setAction]=useState(null);
  const [overview,setOverview]=useState({q:'',status:'',pending:false,page:1});
  const tenants=useRead('/tenants',version);
  const items=tenants.value?.items || [];
  const pending=items.reduce((n,t)=>n+(t.pendingCount||0),0);
  const selected=items.find(t=>t.id===view.tenant);
  useEffect(()=>{
    function back(){setAction(null);setView(readView());}
    addEventListener('popstate',back);
    return ()=>removeEventListener('popstate',back);
  },[]);
  function go(tab,tenant='',focus=false) {
    const suffix = tab ? (tab===1?'reconciliation/':'records/')+(tenant?'?tenantId='+encode(tenant):'')
      : tenant ? 'tenants/'+encode(tenant)+'/' : '';
    history.pushState(null,'',root+suffix);
    setAction(null);
    setView({tab,tenant,focus});
  }
  const refresh=()=>setVersion(n=>n+1);
  const props={go,items,version,refresh,view,selected};
  return <Shell {...{user,view,pending,go,onLogout}}>
    <Operations {...{user,refresh,action,setAction,items,view}} key={user.id}>
      {open=><Load read={tenants}>
        {view.invalid || (view.tenant&&!selected)
          ? <div className="pt-panel"><p role="alert">当前页面不可用或不在授权范围内。</p><Button onClick={()=>go(0)}>返回租户额度</Button></div>
          : view.tab ? <Ledger key={view.tab+'-'+view.tenant} {...props} open={open}/>
          : view.tenant ? <Detail key={view.tenant} {...props} open={open}/>
          : <Overview {...props} open={open} filters={overview} setFilters={setOverview}/>}
      </Load>}
    </Operations>
  </Shell>;
}

export default function App() {
  const [user,setUser]=useState();
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  const returnPath=useRef(root);
  function signedOut(expired=false) {
    const {tab,tenant,invalid}=readView();
    const safeTenant=/^[a-zA-Z0-9_-]{1,160}$/.test(tenant||'');
    const target=tab?(tab===1?'reconciliation/':'records/')+(safeTenant?'?tenantId='+encode(tenant):'')
      :safeTenant?'tenants/'+encode(tenant)+'/':'';
    returnPath.current=expired&&!invalid?root+target:root;
    if(location.pathname!==login) history.replaceState(null,'',login);
    setUser(null);
    setError('');
  }
  function signedIn(value) {
    if(location.pathname===login || location.pathname===login.slice(0,-1)) history.replaceState(null,'',returnPath.current);
    setUser(value);
    setError('');
  }
  useEffect(()=>{
    let active=true;
    request('/me').then(u=>{if(active)signedIn(u);},e=>{
      if(!active)return;
      if(e.status===401) signedOut(true);
      else setError(e.message);
    });
    function expire(){active=false;signedOut(true);}
    addEventListener('platform-session-expired',expire);
    return()=>{active=false;removeEventListener('platform-session-expired',expire);};
  },[attempt]);
  useEffect(()=>{
    if (!user) return;
    let live=true, last=0;
    function activity(event){
      if(!event.isTrusted || document.hidden || Date.now()-last<60000)return;
      last=Date.now();
      request('/activity',{}).catch(()=>{last=0;});
    }
    function check(){
      if(document.hidden)return;
      request('/me').then(u=>{
        if(live&&(u.id!==user.id||u.name!==user.name||JSON.stringify(u.tenants)!==JSON.stringify(user.tenants))){
          location.reload();
        }
      },e=>{if(live&&e.status===401)signedOut(true);});
    }
    const events=['pointerdown','keydown','wheel','touchstart'];
    events.forEach(type=>document.addEventListener(type,activity,{passive:true}));
    document.addEventListener('visibilitychange',check);
    addEventListener('pageshow',check);
    return()=>{
      live=false;
      events.forEach(type=>document.removeEventListener(type,activity));
      document.removeEventListener('visibilitychange',check);
      removeEventListener('pageshow',check);
    };
  },[user]);
  if(error)return <div className="pt-state" role="alert"><p>{error}</p><Button onClick={()=>{setError('');setAttempt(n=>n+1);}}>重试</Button></div>;
  if(user===undefined)return <div className="pt-state" role="status">正在验证平台身份…</div>;
  if(!user)return <Login onLogin={signedIn}/>;
  return <Workspace key={user.id} user={user} onLogout={signedOut}/>;
}
