import {overviewFetch,verifyOverview} from '../../src/study-overview-read.js';
import {getPlatformUser} from '../../src/platform-user.js';
import {studyExecutionScope} from '../../src/study-overview-route.js';
import {studyDataHref} from '../../src/study-data-navigation.js';
import './subject-data.css';
import {formalTasksUrl} from '../../src/formal-tasks-session.js';

import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {overviewProgress} from '../../src/study-overview-progress.js';

import {selectFormalProtocol} from '../../src/formal-preparation-session.js';
import {protocolStatusLabel} from '../../src/execution-release-session.js';
import StudyDueVisits from './StudyDueVisits.jsx';
import StudyOutputs from './StudyOutputs.jsx';
import StudyCenters from './StudyCenters.jsx';
import StudyWorkflowNav from './StudyWorkflowNav.jsx';
import StudyOverviewLayout from './StudyOverviewLayout.jsx';
import {readResearchProjectRoute,researchProjectUrl,researchProjectsUrl} from '../../src/research-projects-session.js';
import {useResearchProjectAccess} from './research-project-hooks.js';

export function FormalOverview({item,studyId,authenticated,onRetry}){
  const [centerCount,setCenterCount]=useState(null);
  const [readCenters,setReadCenters]=useState(false);
  const {project,study,preparation}=item;
  const scope=studyExecutionScope(study,studyId);
  const {active,detail}=overviewProgress(item);
  const canVisit=item.workflowCapabilities?.canReadVisits===true;
  const protocol=preparation?.executingProtocol??selectFormalProtocol(preparation?.protocols).protocol;
  const preparing=active==='prepare';
  const visits=canVisit&&(preparing&&item.counts?.subjects===0&&!preparation.executingProtocol
    ? <section id="study-due-visits" tabIndex={-1} className="rs-panel rs-upcoming" aria-label="今日待访视">
       <h2>访视安排</h2><p>尚无受试者。请先核对方案和入组条件。</p>
      </section>
    : <StudyDueVisits compact studyId={studyId} enabled={authenticated}/>);
  return <StudyOverviewLayout
    project={project} groupName={study.groupName} status={preparation?.label||'研究状态待核对'}
    summaryAction={project?.id&&<a href={researchProjectUrl(project.id)}>课题资料</a>}
    counts={{...item.counts,centers:centerCount}}
    designScope={item.capabilities?.canOpenDesignWorkspace===true?scope:null}
    memberScope={item.capabilities?.canOpenMembers===true?scope:null}
    subjectActions={canVisit&&<a className="study-data-link" href={studyDataHref(studyId)}>受试者与数据</a>}
    taskAction={canVisit&&item.myTasks!==undefined&&<a href={formalTasksUrl({studyId})}>全部任务</a>}
    studyId={studyId} myTasks={canVisit?item.myTasks:undefined}
    centers={readCenters?<StudyCenters key={studyId} studyId={studyId} onCount={setCenterCount}/>:<p role="status">正在读取研究中心…</p>}
    onOpenCenters={()=>setReadCenters(true)}
    outputs={authenticated&&<StudyOutputs studyId={studyId} scope={scope} capabilities={item.workflowCapabilities}/>}
    dueVisits={visits} preparing={preparing}
    workflow={<StudyWorkflowNav item={item} studyId={studyId} active={active} onRetry={onRetry}/>}
  >
    {protocol&&!preparation.executingProtocol&&<p>{protocol.title} · 第 {protocol.versionNumber} 版 · {protocolStatusLabel(protocol.status)}</p>}
    {(active!=='visits'||item.counts?.subjects===0)&&<p>{detail}</p>}
    {Array.isArray(preparation?.items)&&preparation.items.length>0&&<ul>{preparation.items.map(entry=><li key={entry.key}>{entry.label} · {entry.message??(entry.status==='ready'?'已准备':'待准备')}</li>)}</ul>}
  </StudyOverviewLayout>;
}

const CurrentOverview=React.memo(FormalOverview);

export default function ResearchStudyOverview(){
  let route,routeError;try{route=readResearchProjectRoute('s01',location.search);}catch(error){routeError=error.message;}
  const [state,setState]=useState({kind:'loading'});
  const inFlight=useRef(null);
  const snapshot=useRef(null);
  const access=useResearchProjectAccess(()=>{
    snapshot.current=null;
    setState({kind:'restricted'});
  },{
    pollWithRead:true,shouldRevalidate:()=>!inFlight.current,
    overviewFetch:(url,init)=>overviewFetch(getPlatformUser(),location.pathname+location.search,snapshot.current,url,init)
  });
  const retry=useRef(access.retry);
  retry.current=access.retry;
  const onRetry=React.useCallback(()=>retry.current(),[]);
  const id=route?.id;
  useEffect(()=>{
    if(!access.authenticated||!id||routeError)return;
    const controller=new AbortController();
    inFlight.current=controller;
    const release=()=>{if(inFlight.current===controller)inFlight.current=null;};
    setState(current=>current.kind==='ready'?current:{kind:'loading'});
    const routeKey=location.pathname+location.search;
    access.client.request('/research-studies/'+id,{signal:controller.signal}).then(data=>{
      if(controller.signal.aborted||routeKey!==location.pathname+location.search)return;
      const next=verifyOverview(data,getPlatformUser(),routeKey,id,snapshot.current);
      if(next===snapshot.current)return;
      snapshot.current=next;
      setState({kind:'ready',item:next.item});
    }).catch(error=>{
      if(controller.signal.aborted||error.code==='RESEARCH_STALE')return;
      snapshot.current=null;
      setState({kind:'error',message:error.message});
    }).finally(release);
    return()=>{controller.abort();release();};
  },[id,access.authenticated,access.client,access.revision,routeError]);
  const identityFailed=!access.authenticated&&access.identityStatus!=='checking';
  const error=routeError||access.accessError||state.message||(identityFailed?'无法核对当前登录身份，请重新登录或重试。':'');
  return <main className="platform-main page rs-overview real-study-overview rh-study-overview">
    {error?<section className="rs-card" role="alert"><p>{error}</p>{!routeError&&<Button onClick={identityFailed?()=>window.location.reload():access.retry}>重新读取</Button>}</section>:
      access.authenticated&&state.kind==='ready'?<CurrentOverview key={id} item={state.item} studyId={id} authenticated onRetry={onRetry}/>:
      <p role="status">正在读取研究概览…</p>}
    {error&&<a className="rs-back" href={researchProjectsUrl}>返回我的课题</a>}
  </main>;
}
