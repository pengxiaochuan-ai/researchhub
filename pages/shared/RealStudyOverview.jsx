import React,{useEffect,useState} from 'react';
import {createResearchProjectsClient,researchProjectsUrl,researchStudyUrl} from '../../src/research-projects-session.js';
import {projectDirectoryStatus,readResearchExecution} from '../../src/research-directory-session.js';
import {studyTasksUrl} from '../../src/study-tasks-session.js';
import {readStudyOverviewLocation} from '../../src/study-overview-route.js';
import StudyOverviewLayout from './StudyOverviewLayout.jsx';

export function ExecutionOverview({scope,data}){
  const {project,group,counts}=data;
  return <StudyOverviewLayout
    project={{title:project.name,description:project.description}} groupName={group.name}
    status={projectDirectoryStatus(project)} counts={counts}
    designScope={project.canOpenDesignWorkspace===true?scope:null} memberScope={scope}
    taskAction={project.canReadTasks===true&&<a href={studyTasksUrl(scope)}>查看执行任务</a>}
  >
    <p>当前可查看课题资料和成员。受试者、访视与分析需在有权访问的执行研究中办理。</p>
    {project.canOpenDesignWorkspace&&<p>可从“研究方案草稿”继续设计。草稿不代表方案已批准。</p>}
  </StudyOverviewLayout>;
}

function ScopedStudyOverview({scope}){
  const [state,setState]=useState({kind:'loading'}),[retry,setRetry]=useState(0);
  useEffect(()=>{
    let controller,sequence=0;
    const read=()=>{
      controller?.abort();
      controller=new AbortController();
      const current=++sequence;
      setState({kind:'loading'});
      readResearchExecution(createResearchProjectsClient().request,scope,{signal:controller.signal}).then(data=>{
        if(current!==sequence)return;
        // Only a verified project-to-study association can select a canonical study.
        if(data.linkedStudyId){window.location.replace(researchStudyUrl(data.linkedStudyId));return;}
        setState({kind:'ready',data});
      }).catch(error=>{
        if(current!==sequence||error.name==='AbortError')return;
        setState({kind:error.status===401?'signed-out':[403,404].includes(error.status)?'forbidden':'error',message:error.message});
      });
    };
    const onFocus=()=>{if(document.visibilityState==='visible')read();};
    const onRestore=event=>{if(event.persisted)read();};
    window.addEventListener('pageshow',onRestore);
    window.addEventListener('qiyan:user-change',read);
    window.addEventListener('focus',onFocus);
    document.addEventListener('visibilitychange',onFocus);
    read();
    return()=>{
      sequence++;controller.abort();
      window.removeEventListener('pageshow',onRestore);
      window.removeEventListener('qiyan:user-change',read);
      window.removeEventListener('focus',onFocus);
      document.removeEventListener('visibilitychange',onFocus);
    };
  },[scope.studyGroupId,scope.researchProjectId,retry]);
  if(state.kind==='ready')return <ExecutionOverview scope={scope} data={state.data}/>;
  if(state.kind==='loading')return <p role="status">正在读取研究概览…</p>;
  return <section className="rs-card" role="alert">
    <p>{state.message}</p>
    {state.kind==='error'&&<button type="button" onClick={()=>setRetry(x=>x+1)}>重新读取</button>}
    {state.kind==='signed-out'&&<a href="/pages/p003/">前往登录</a>}
  </section>;
}

export default function RealStudyOverview(){
  let scope,error;try{scope=readStudyOverviewLocation(location.search);}catch(caught){error=caught;}
  return <main className="platform-main page rs-overview real-study-overview rh-study-overview">
    {error?<section className="rs-card" role="alert"><p>{error.message}</p></section>:<ScopedStudyOverview scope={scope}/>}
    <a className="rs-back" href={researchProjectsUrl}>返回我的课题</a>
  </main>;
}
