import {PersonalQuotaProvider} from './PersonalTokenQuota.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import {researchProjectsUrl} from '../../src/research-projects-session.js';
import { createAuthClient } from '../../src/auth-session.js';
import HubAgentPanel from './HubAgentPanel.jsx';
import ReportQaWorkspace from './ReportQaWorkspace.jsx';
import {readReportQaRoute,reportQaHref} from '../../src/report-asset-qa.js';
import ArticleAgentPanel from './ArticleAgentPanel.jsx';
import {AgentHistoryProvider} from './AgentHistory.jsx';
import {readArticleAiRoute,articleAiHref,hubAiRouteHref,resolveHubAiScope} from '../../src/article-ai-session.js';
import StudyDataAiContext,{useStudyDataAiContext} from './StudyDataAiContext.jsx';
import './real-ai-workspace.css';

export default function RealAiWorkspace() {
  const client = useMemo(() => createAuthClient({ tenantSlug: import.meta.env.VITE_AUTH_TENANT_SLUG }), []);
  const [state, setState] = useState({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const readRoute=()=>{
    const search=globalThis.location?.search??'',qa=readReportQaRoute(search);
    if(qa)return {...qa,kind:qa.invalid?'invalid':'report-qa'};
    const entry=readArticleAiRoute(search);
    if(entry.kind!=='invalid')return entry;
    const params=new URLSearchParams(search);
    return {...entry,invalidProject:params.has('studyGroupId')||params.has('researchProjectId')};
  };
  const [route,setRoute]=useState(readRoute);
  const [historyRevision,setHistoryRevision]=useState(0);
  const dataContext=useStudyDataAiContext({user:state.user,route,paused:state.kind!=='ready'||state.checking});
  useEffect(()=>{const read=()=>setRoute(readRoute());window.addEventListener('popstate',read);return()=>window.removeEventListener('popstate',read);},[]);
  useEffect(() => {
    let sequence = 0, active = true;
    const read = event => {
      const turn = ++sequence;
      setState(current => {
        const identity=event?.detail;
        const changed=identity&&identity.status!=='checking'&&(!identity.authenticated||identity.id!==current.user?.accountId);
        return current.user&&!changed?{...current,checking:true,message:''}:{kind:'loading'};
      });
      client.me().then(user => { if (active && turn === sequence) setState(user ? { kind: 'ready', user,checking:false } : { kind: 'signed-out' }); })
        .catch(error => { if (active && turn === sequence) setState(current=>current.user?{...current,checking:true,message:error.message}:{kind:'error',message:error.message}); });
    };
    const visible = () => { if (!document.hidden) read(); };
    read(); window.addEventListener('qiyan:user-change', read); window.addEventListener('focus', visible);
    return () => { active = false; sequence++; window.removeEventListener('qiyan:user-change', read); window.removeEventListener('focus', visible); };
  }, [client, attempt]);
  const status = state.kind === 'loading' ? '正在核验当前账号与科研 Agent…' : state.kind === 'signed-out'
    ? '请先登录，注册不自动取得私有 Study 或 Agent 权限。' : state.kind === 'error' ? state.message : '';
  const renderContext = content => content?<aside className="contextRail" aria-label="本次参考资料">{content}</aside>:null;
  const returnTo=route.kind==='report-qa'?reportQaHref(route.scope,route.assetId,route.version):route.kind==='article'?articleAiHref(route.recordId,route.recovery,route):route.kind==='hub'?hubAiRouteHref(route):'/pages/ai01/';
  const scope=resolveHubAiScope(state.user,route);
  const project=scope&&state.user?.studyGroups?.find(g=>g.id===scope.studyGroupId)?.researchProjects.find(p=>p.id===scope.researchProjectId);
  const unavailable=state.kind==='ready'&&route.studyGroupId&&!scope;
  const accountKey=JSON.stringify([state.user?.tenantId,state.user?.accountId,state.user?.authVersion,state.user?.studyGroups?.map(g=>[g.id,g.researchProjects.map(p=>p.id)])]);
  const identityKey=[accountKey,scope?.studyGroupId,scope?.researchProjectId].join(':');
  const navigate=href=>{history.pushState(null,'',href);setRoute(readRoute());};
  const startDraft=()=>{
    const href=hubAiRouteHref(route,null);
    if(route.sessionId)history.pushState(null,'',href);
    setRoute({...readArticleAiRoute(new URL(href,location.origin).search),instanceKey:crypto.randomUUID()});
  };
  const created=(id,{preserveComposer=false}={})=>{history.replaceState(null,'',hubAiRouteHref(route,id));setHistoryRevision(v=>v+1);setRoute(previous=>({...readArticleAiRoute(location.search),...(preserveComposer?{instanceKey:previous.instanceKey??previous.sessionId??''}:{})}));};
  return <AgentHistoryProvider key={accountKey} user={state.user} navigate={navigate} refreshKey={historyRevision}><PersonalQuotaProvider user={state.user} paused={state.kind!=='ready'||state.checking}><main className="platform-main real-ai-workspace" aria-busy={state.checking||state.kind==='loading'}>
    {state.checking&&<p className="real-ai-revalidation" role={state.message?'alert':'status'}>{state.message||'正在重新核验当前身份；会话与未发送输入保留，核验前暂停提交。'}{state.message&&<button onClick={()=>setAttempt(x=>x+1)}>重新核验</button>}</p>}
    {state.kind === 'ready'&&route.kind!=='invalid'&&!unavailable ? route.kind==='report-qa'
      ? <ReportQaWorkspace key={[state.user.tenantId,state.user.accountId,state.user.authVersion,route.scope.studyGroupId,route.scope.researchProjectId,route.assetId,route.version].join(':')} user={state.user} route={route} paused={state.checking}/>
      : route.kind==='article'
      ? <ArticleAgentPanel scope={scope} route={route} key={identityKey+':'+(route.articleSessionId??'')+':'+route.recordId+':'+(route.recovery?.requestKey??'')+':'+(route.recovery?.inputHash??'')} user={state.user} recordId={route.recordId} recovery={route.recovery} paused={state.checking} renderContext={renderContext}/>
      : <HubAgentPanel scope={scope} explicitProject={Boolean(route.studyGroupId&&project)} key={identityKey+':'+(route.instanceKey??route.sessionId??'')} user={state.user} sessionId={route.sessionId} uploadStudyId={dataContext.kind==='ready'?route.uploadStudyId:undefined} acquisitionContext={dataContext.kind==='ready'?dataContext.context:undefined} contextNotice={project&&!route.uploadStudyId?<p className="ai-project-context">当前研究：{project.name}</p>:<StudyDataAiContext state={dataContext}/>} onNewConversation={startDraft} onSessionCreated={created} paused={state.checking||dataContext.blocked} layout="workbench" /> :
      <div className="workspace"><section className="conversationList"><button className="newChat" disabled>＋ 新建对话</button><p>会话将在授权核验后显示。</p></section>
        <section className="chat"><div className="thread">
          <p role={state.kind==='error'||route.kind==='invalid'||unavailable?'alert':'status'}>
            {unavailable?'当前账号无法访问该研究，请返回我的课题核对权限。':route.invalidProject?'研究入口参数无效，请从研究概览重新进入。':route.kind==='invalid'?'资料问答入口参数无效，请返回原资料重新进入。':status}
          </p>
          {(unavailable||route.invalidProject)&&<a href={researchProjectsUrl}>返回我的课题</a>}
          {state.kind==='signed-out'&&route.kind!=='invalid'&&<a href={'/pages/p003/?returnTo='+encodeURIComponent(returnTo)}>前往登录</a>}
          {route.kind==='invalid'&&!route.invalidProject&&<a href="/pages/e01/">返回论文列表</a>}
          {state.kind==='error'&&<button onClick={()=>setAttempt(x=>x+1)}>重新核验</button>}
        </div>
          <div className="composer"><label htmlFor="ai-unavailable-question">研究问题</label><textarea id="ai-unavailable-question" placeholder="核验授权后开始提问" disabled /><button disabled>发送</button></div></section></div>}
  </main></PersonalQuotaProvider></AgentHistoryProvider>;
}
