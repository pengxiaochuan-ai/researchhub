import {SubjectNavigation} from './SubjectNavigation.jsx';
import FullStudySimulationStage from './FullStudySimulationStage.jsx';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import CaptureImport from './CaptureImport.jsx';
import CaptureVisit,{visitStatus} from './CaptureVisit.jsx';
import {visitOriginalStatus} from '../../src/visit-workflow-session.js';
import {captureErrors} from '../../src/feature-capture-messages.js';
import CaptureVisitList from './CaptureVisitList.jsx';
import CaptureQueries from './CaptureQueries.jsx';
import useFormalCapture from './useFormalCapture.js';
import {readCaptureRoute,captureUrl,schemaFields,sameSetupVisit,visitQuality} from '../../src/formal-capture-session.js';
import './workflow-pages.css';
import './research-execution-preparation.css';
import './formal-capture.css';
function QualityContext({route,view}){
 const visit=view.visit, assignmentId=view.capture?.assignment.id;
 if(!visit)return <div className="ep-actions"><a href={captureUrl('s09',route.studyId)}>查看访视与采集记录</a></div>;
 const summary=visitQuality(visit);
 const back=captureUrl('s09',route.studyId,{visitId:visit.id});
 const issue=visit.featureCapture?.issue;
 const returnTo=captureUrl('s09',route.studyId,{visitId:visit.id,assignmentId,queryId:route.queryId});
 return <section className="fc-visit-summary" aria-label="本次访视采集进度">
  <h2>{visit.subject.subjectId} · {visit.visitPlan.name}</h2>
  <p>{[visitStatus[visit.status]||'状态待核对',
   summary?.forms?'必填表单已提交 '+summary.submitted+'/'+summary.forms:null,
   summary?.exempt?'已豁免或不适用 '+summary.exempt+' 项':null,
   summary?.originals?'必采原件已核验 '+summary.verified+'/'+summary.originals:null].filter(Boolean).join(' · ')}</p>
  {!summary&&<p role="alert">采集进度暂不可核对，请返回访视查看。</p>}
  {issue&&<p role="alert">{issue==='personnel'?captureErrors.FEATURE_CAPTURE_PERSONNEL:captureErrors.FEATURE_CAPTURE_SETUP}</p>}
  {summary?.pending.map(({requirement:r,status,assignmentId:form})=><div className="ep-actions" key={r.id}>
   <a href={form?captureUrl('s09',route.studyId,{visitId:visit.id,assignmentId:form}):back+'#capture-requirement-'+r.id}
    aria-label={(form?'打开表单':'查看采集要求')+' · '+r.name}>{r.name}</a>
   <span>{status||(visit.originals?.[r.id]==='registered'?'已归档，待核验':visitOriginalStatus(visit,r))}</span>
  </div>)}
  <div className="ep-actions"><a href={returnTo}>返回本次访视</a>
   {summary?.submitted>0&&<a href={back+'#visit-review'}>{visit.status==='completed'?'查看审阅记录':'核对审阅与锁定'}</a>}
  </div>
 </section>;
}

export default function FormalCaptureWorkspace({pageId}){
 let route,invalid;try{route=readCaptureRoute(pageId,location.search);}catch(e){invalid=e.message;}
 useEffect(()=>{document.title=(pageId==='s09'?'访视与数据录入':'数据质量详情')+'｜岐研';},[pageId]);
 const session=useFormalCapture(route);
 const checkAssignment=!session.verified&&session.pending?.domain==='visit'&&session.pending.action==='assign';
 const setup=session.pending?.setup?session.pending:null;
 const here=setup&&pageId==='s09'&&session.view?.visit?.id===setup.visitId;
 const mismatched=here&&!sameSetupVisit(setup,session.view.visit);
 const host=useRef(null),dirty=useRef({}),allowLeave=useRef(false),[leave,setLeave]=useState(null),markDirty=useCallback((key,value)=>{dirty.current[key]=value;},[]);
 useEffect(()=>{dirty.current={};},[session.actor,session.revision]);
 useEffect(()=>{const protectedState=()=>Object.values(dirty.current).some(Boolean)||session.pending,unload=e=>{if(!allowLeave.current&&protectedState()){e.preventDefault();e.returnValue='';}},navigate=e=>{if(!protectedState()||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const link=e.target.closest?.('a[href],button[data-page],.qiyan-context-breadcrumb button,.qiyan-header-brand');if(!link||link.target==='_blank')return;let url=link.href;if(link.dataset.page){url='/pages/'+link.dataset.page+'/';}else if(link.closest('.qiyan-context-breadcrumb'))url=link.textContent==='研究概览'&&route?'/pages/s01/?'+new URLSearchParams({researchStudy:'1',studyId:route.studyId}):'/pages/p01/';else if(link.matches('.qiyan-header-brand'))url='/pages/p002/';if(!url)return;const target=new URL(url,location.href);if(target.href===location.href||target.origin===location.origin&&target.pathname===location.pathname&&target.search===location.search)return;e.preventDefault();e.stopPropagation();setLeave({url:target.href,trigger:link});};window.addEventListener('beforeunload',unload);document.addEventListener('click',navigate,true);return()=>{window.removeEventListener('beforeunload',unload);document.removeEventListener('click',navigate,true);};},[session.pending,session.busy,route?.studyId]);
 session.go=url=>{allowLeave.current=true;location.assign(url);};
 const view=session.view;
 const formId=view?.capture?.assignment.formVersion?.id;
 const selectedName=formId&&view.visit?.visitPlan.requirements.find(r=>r.kind==='form_response'&&r.config?.formVersionId===formId)?.name;
 if(!route)return <main className="platform-main execution-preparation rh-formal-capture"><div className="wf-content"><p role="alert">{invalid}</p><a href="/pages/p01/">返回我的工作台</a></div></main>;
 return <main ref={host} className="platform-main execution-preparation rh-formal-capture" aria-busy={session.busy}><div className="wf-content ep-content">
  {session.verified&&<SubjectNavigation studyId={route.studyId} subjectId={view?.visit?.subject?.id} visitId={view?.visit?.id} assignmentId={view?.capture?.assignment.id} active={pageId==='s09'?'follow':'quality'} identity={session.actor+':'+session.authVersion}/>}{session.error&&<p className="ep-error" role="alert">{session.error}</p>}{session.notice&&<p role="status">{session.notice}</p>}
  {(!session.verified||session.pending||!view)&&<div className="ep-actions">
   {setup&&view&&!here?<a href={captureUrl('s09',route.studyId,{visitId:setup.visitId})}>返回原访视核对结果</a>:
    mismatched?<p role="alert">本次访视的入组或方案已变化，请联系研究负责人核对原操作。</p>:
    setup&&view?(!session.busy&&!session.checking&&<>
     <Button disabled={session.checking} onClick={()=>void session.recover()}>核对上次操作结果</Button>
     {session.canRetry&&<Button disabled={session.checking||!session.verified} onClick={()=>void session.recover(true)}>按原请求重试</Button>}
    </>):<>
     {!session.verified&&!checkAssignment&&<Button disabled={session.busy} onClick={()=>void session.load()}>重新核对当前状态</Button>}
     {session.pending&&!setup&&!session.busy&&!session.checking&&<><Button disabled={(!session.verified&&!checkAssignment)||session.busy||session.checking} onClick={()=>void session.recover()}>核对上次操作结果</Button>{!checkAssignment&&session.canRetry&&<Button disabled={!session.verified||session.busy} onClick={()=>void session.recover(true)}>以原内容重试</Button>}</>}
    </>}
   {!view&&!session.error&&!session.notice&&<p role="status">{route.assignmentId&&pageId==='s09'?'正在读取已分配的表单…':'正在读取当前研究…'}</p>}
  </div>}
  {view&&pageId==='s09'&&<FullStudySimulationStage route={route} session={session} onDirty={markDirty}/>}{view&&pageId==='s09'&&<Card title={view.visit?null:"随访安排"}>{view.visit?<CaptureVisit key={view.visit.id} route={route} session={session} onDirty={markDirty}/>:<><CaptureVisitList key={JSON.stringify([session.actor,session.authVersion,route.studyId])} studyId={route.studyId} session={session}/><CaptureImport route={route} session={session} onDirty={markDirty}/></>}</Card>}{view&&pageId==='s05'&&<Card>
   {session.verified&&<QualityContext route={route} view={view}/>}
   {session.verified&&<div className="ep-actions">
    <span>{view.capture?'疑问范围：当前表单':'疑问范围：本研究全部访视'}</span>{selectedName&&<strong>{selectedName}</strong>}
    {!view.queries?.items?.length&&<span>没有疑问不代表质控通过。</span>}
    {view.capture&&<a href={captureUrl('s05',route.studyId,{visitId:view.visit.id})}>查看全研究疑问</a>}
   </div>}
   <CaptureQueries route={route} session={session} fields={schemaFields(view.capture?.assignment.formVersion.schema)??[]} target={view.query?.query.target.ref??view.capture?.response?.ref} onDirty={markDirty}/></Card>}{leave&&<ConfirmDialog title={session.pending?'上次操作仍待核对':'离开前保留修改'} confirmLabel="离开此页" returnFocus={leave.trigger} fallbackFocus={host.current} onCancel={()=>setLeave(null)} onConfirm={()=>{dirty.current={};allowLeave.current=true;location.assign(leave.url);}}><p>{session.pending?'未确认结果仍会保留核对标记；返回后请先核对，不能重新提交新操作。':'未保存输入只在此页保留；离开将丢失。请先暂存，或确认放弃。'}</p></ConfirmDialog>}</div></main>;
}
