import AdmissionBoundary from '../../shared/AdmissionStatus.jsx';
import React,{useEffect,useState} from 'react';
import {Button} from '../../shared/Components.jsx';
import {createRoot} from 'react-dom/client';
import {Home,BookOpen,Box,BrainCircuit,Landmark,ChevronRight,Folder,ClipboardCheck,Sparkles,Clock,FileText,ArrowRight,CalendarDays,RefreshCw} from 'lucide-react';
import {getPlatformUser} from '../../../src/platform-user.js';
import {fetchMyResearchOverview} from '../../../src/my-research-api.js';
import './style.css';
import PersonalOverview from '../../shared/PersonalOverview.jsx';
import {createResearchProjectsClient} from '../../../src/research-projects-session.js';
import {readProtocolReviewRange} from '../../../src/protocol-review-queue.js';
import {useResearchDirectory} from '../../shared/research-directory-hooks.js';

function Nav(){return <aside><nav aria-label="主要导航"><button type="button" className="active"><Home/>我的工作台</button><button type="button"><BookOpen/>领域研究</button><button type="button"><BrainCircuit/>岐研 AI</button><button type="button"><Box/>科研资产</button><button type="button"><Landmark/>管理与治理</button></nav><div className="aihelp"><Sparkles/><div><b>岐研 AI 助手</b><small>在已授权的研究与资料中工作</small></div><ChevronRight/></div><div className="collapse">‹　收起菜单</div></aside>}
function WorkbenchLoading(){
 return <main className="platform-main" aria-busy="true">
  <div className="p01-loading">
   <div className="hello"><div><h1>我的工作台</h1><p role="status">正在加载…</p></div></div>
   <div className="workspace" aria-hidden="true">
    <div className="center">
     <div className="hub"/>
     <div className="stats">{[1,2,3,4].map(n=><div className="stat" key={n}/>)}</div>
     <div className="panel"/>
    </div>
    <div className="rail"><div className="railCard"/><div className="railCard"/></div>
   </div>
  </div>
 </main>;
}

function WorkbenchAccess({status,retry}){
 if(status==='loading')return <WorkbenchLoading/>;
 const signedOut=status==='signed-out';
 return <main className="platform-main">
  <section className="page-state personal-auth-state" role={signedOut?'status':'alert'}>
   <h1>{signedOut?'登录后查看我的工作台':'暂时无法核对工作台访问权限'}</h1>
   {signedOut?<a className="primary-link" href="/pages/p003/?returnTo=%2Fpages%2Fp01%2F">前往登录</a>
    :<Button onClick={retry}>重新核对</Button>}
  </section>
 </main>;
}
// The shell already coalesces focus and auth-refresh. Read the three panels
// from its completed identity round, not separately on each browser event.
function App(){
 const [{user,round},setSession]=useState(()=>({user:getPlatformUser(),round:0}));
 useEffect(()=>{
  const changed=()=>setSession(old=>({user:getPlatformUser(),round:old.round+1}));
  const visible=()=>{
   if(document.visibilityState==='visible')window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));
  };
  const restored=e=>{if(e.persisted)visible();};
  window.addEventListener('qiyan:user-change',changed);
  window.addEventListener('pageshow',restored);
  document.addEventListener('visibilitychange',visible);
  return()=>{
   window.removeEventListener('qiyan:user-change',changed);
   window.removeEventListener('pageshow',restored);
   document.removeEventListener('visibilitychange',visible);
  };
 },[]);
 return <Workspace key={JSON.stringify([user.id,user.authVersion,user.authenticated])} user={user} round={round}/>;
}
function usePendingDecisions(ready,round){
 const [range,setRange]=useState(5),[revision,refresh]=useState(0),[state,setState]=useState(null);
 useEffect(()=>{
  if(!ready)return;
  const controller=new AbortController();
  const client=createResearchProjectsClient();
  setState({kind:'loading'});
  // Let the overview and directory start first; do not wait for their responses.
  const timer=setTimeout(()=>{
   readProtocolReviewRange(client.request,'pending',range,{signal:controller.signal,workbench:true}).then(result=>{
    if(!controller.signal.aborted)setState({kind:'ready',round,...result});
   }).catch(error=>{
    if(controller.signal.aborted)return;
    setState({kind:'error',round});
    if(error.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));
   });
  },0);
  return()=>{clearTimeout(timer);controller.abort();client.invalidate();};
 },[ready,round,range,revision]);
 return {...(ready&&state?.round===round?state:{kind:'loading'}),
  retry:()=>refresh(x=>x+1),more:()=>setRange(x=>x+5)};
}
function Workspace({user,round}){
 const [state,setState]=useState({kind:'checking'}),[retry,setRetry]=useState(0);
 const projectDirectory=useResearchDirectory({limit:5,pollAccess:false,refreshKey:round});
 useEffect(()=>{
  if(!user.authenticated){
   setState({kind:user.status==='unavailable'?'error':user.status==='checking'?'checking':'signed-out'});
   return;
  }
  const controller=new AbortController();
  setState({kind:'loading'});
  fetchMyResearchOverview({signal:controller.signal}).then(data=>{
   if(!controller.signal.aborted)setState({kind:'ready',data});
  }).catch(error=>{
   if(controller.signal.aborted)return;
   setState({kind:error.code==='MY_RESEARCH_UNAUTHENTICATED'?'signed-out':'error',message:error.message});
  });
  return()=>controller.abort();
 },[user,round,retry]);
 const decisions=usePendingDecisions(user.authenticated,round);
 if(state.kind==='checking'||state.kind==='loading')return <><Nav/><WorkbenchLoading/></>;
 if(state.kind==='signed-out')return <><Nav/><WorkbenchAccess status="signed-out"/></>;
 return <><Nav/><main className="platform-main">
  {state.kind==='ready'?<PersonalOverview data={state.data} decisions={decisions} projectDirectory={projectDirectory}
   onRetryProjectDirectory={projectDirectory.retry}
   onAccessLost={error=>setState({kind:error.status===401?'signed-out':'error',message:error.message})}/>
   :<section className="page-state personal-auth-state" role="alert">
    <div className="state-icon"><RefreshCw/></div><h2>首页数据暂时不可用</h2>
    <p>{state.message??'请稍后重试。'}</p><Button onClick={()=>setRetry(x=>x+1)}>重新读取</Button>
   </section>}
 </main></>;
}
createRoot(document.getElementById('root')).render(<AdmissionBoundary renderPending={props=><WorkbenchAccess {...props}/>}><App/></AdmissionBoundary>);
