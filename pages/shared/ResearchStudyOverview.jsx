import {studyExecutionScope} from '../../src/study-overview-route.js';
import {studyDataHref} from '../../src/study-data-navigation.js';
import './subject-data.css';
import {formalTasksUrl} from '../../src/formal-tasks-session.js';
import {subjectUrl} from '../../src/research-subjects-session.js';
import React,{useEffect,useState} from 'react';
import {Button} from './Components.jsx';
import StudyDueVisits from './StudyDueVisits.jsx';
import StudyCenters from './StudyCenters.jsx';
import StudyWorkflowNav from './StudyWorkflowNav.jsx';
import StudyOverviewLayout from './StudyOverviewLayout.jsx';
import {readResearchProjectRoute,researchProjectUrl,researchProjectsUrl} from '../../src/research-projects-session.js';
import {useResearchProjectAccess} from './research-project-hooks.js';

export function FormalOverview({item,studyId,authenticated,onRetry}){
  const [centerCount,setCenterCount]=useState(null);
  const {project,study,preparation}=item;
  const scope=studyExecutionScope(study,studyId);
  return <StudyOverviewLayout
    project={project} groupName={study.groupName} status={preparation?.label||'研究状态待核对'}
    summaryAction={project?.id&&<a href={researchProjectUrl(project.id)}>查看课题</a>}
    counts={{...item.counts,centers:centerCount}}
    designScope={item.capabilities?.canOpenDesignWorkspace===true?scope:null}
    memberScope={item.capabilities?.canOpenMembers===true?scope:null}
    subjectActions={<><a href={subjectUrl('s03',studyId)}>查看受试者</a><a className="study-data-link" href={studyDataHref(studyId)}>研究数据</a></>}
    taskAction={<a href={formalTasksUrl({studyId})}>查看执行任务</a>}
    centers={<StudyCenters key={studyId} studyId={studyId} onCount={setCenterCount}/>}
    dueVisits={<StudyDueVisits studyId={studyId} enabled={authenticated}/>}
    stageTitle={preparation?.status==='protocol_executing'?'方案与执行':'研究准备'}
  >
    <p>{preparation?.message||'研究已建立，请准备研究方案、伦理与采集材料，再确认启动条件。'}</p>
    {Array.isArray(preparation?.items)&&<ul>{preparation.items.map((entry,index)=><li key={entry.key??index}>{entry.label}：{entry.message??(entry.status==='ready'?'已准备':'待准备')}</li>)}</ul>}
    {preparation?.executingProtocol?<p>当前执行方案：{preparation.executingProtocol.title} · 第{preparation.executingProtocol.versionNumber}版</p>:<p>建立研究不代表方案已批准或研究已启动。</p>}
    <StudyWorkflowNav item={item} studyId={studyId} onRetry={onRetry}/>
  </StudyOverviewLayout>;
}

export default function ResearchStudyOverview(){
  let route,routeError;try{route=readResearchProjectRoute('s01',location.search);}catch(error){routeError=error.message;}
  const [state,setState]=useState({kind:'loading'});
  const access=useResearchProjectAccess(()=>setState({kind:'restricted'}));
  useEffect(()=>{
    if(!route?.id||routeError)return;
    let live=true;
    setState(current=>current.kind==='ready'?current:{kind:'loading'});
    access.client.request('/research-studies/'+route.id).then(({item})=>{
      if(!live)return;
      if(item?.study?.id!==route.id||item.capabilities?.canRead!==true)throw Error('无法核对当前研究，请重新读取。');
      setState({kind:'ready',item});
    }).catch(error=>{if(live&&error.code!=='RESEARCH_STALE')setState({kind:'error',message:error.message});});
    return()=>{live=false;};
  },[route?.id,access.revision,routeError]);
  const error=routeError||access.accessError||state.message;
  return <main className="platform-main page rs-overview real-study-overview rh-study-overview">
    {error?<section className="rs-card" role="alert"><p>{error}</p>{!routeError&&<Button onClick={access.retry}>重新读取</Button>}</section>:
      state.kind==='ready'?<FormalOverview key={route.id} item={state.item} studyId={route.id} authenticated={access.authenticated} onRetry={access.retry}/>:
      <p role="status">正在读取研究概览…</p>}
    <a className="rs-back" href={researchProjectsUrl}>返回我的课题</a>
  </main>;
}
