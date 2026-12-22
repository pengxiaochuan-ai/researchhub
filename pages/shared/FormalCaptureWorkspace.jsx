import FullStudySimulationStage from './FullStudySimulationStage.jsx';
import {analysisUrl} from '../../src/formal-analysis-session.js';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import CaptureImport from './CaptureImport.jsx';
import CaptureVisit,{visitStatus,date} from './CaptureVisit.jsx';
import CaptureQueries from './CaptureQueries.jsx';
import useFormalCapture from './useFormalCapture.js';
import {readCaptureRoute,captureUrl,schemaFields,sameSetupVisit} from '../../src/formal-capture-session.js';
import './workflow-pages.css';
import './research-execution-preparation.css';
import './formal-capture.css';
const stats=['受试者总数','CRF表单总数','数据问题总数','重大问题','平均解决时长','数据质量评分'];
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
 if(!route)return <main className="platform-main execution-preparation rh-formal-capture"><div className="wf-content"><p role="alert">{invalid}</p><a href="/pages/p01/">返回我的工作台</a></div></main>;
 return <main ref={host} className="platform-main execution-preparation rh-formal-capture" aria-busy={session.busy}><div className="wf-content ep-content">{session.error&&<p className="ep-error" role="alert">{session.error}</p>}{session.notice&&<p role="status">{session.notice}</p>}
  {(!session.verified||session.pending||!view)&&<div className="ep-actions">
   {setup&&view&&!here?<a href={captureUrl('s09',route.studyId,{visitId:setup.visitId})}>返回原访视核对结果</a>:
    mismatched?<p role="alert">本次访视的入组或方案已变化，请联系研究负责人核对原操作。</p>:
    setup&&view?(!session.busy&&<>
     <Button disabled={session.checking} onClick={()=>void session.recover()}>核对上次操作结果</Button>
     {session.canRetry&&<Button disabled={session.checking||!session.verified} onClick={()=>void session.recover(true)}>按原请求重试</Button>}
    </>):<>
     {!session.verified&&!checkAssignment&&<Button disabled={session.busy} onClick={()=>void session.load()}>重新核对当前状态</Button>}
     {session.pending&&!setup&&<><Button disabled={(!session.verified&&!checkAssignment)||session.busy||session.checking} onClick={()=>void session.recover()}>核对上次操作结果</Button>{!checkAssignment&&session.canRetry&&<Button disabled={!session.verified||session.busy} onClick={()=>void session.recover(true)}>以原内容重试</Button>}</>}
    </>}
   {!view&&!session.error&&!session.notice&&<p role="status">{route.assignmentId&&pageId==='s09'?'正在读取已分配的表单…':'正在读取当前研究…'}</p>}
  </div>}
  {view&&pageId==='s09'&&<FullStudySimulationStage route={route} session={session} onDirty={markDirty}/>}{view&&pageId==='s09'&&<Card title="访视与数据录入">{view.visit?<CaptureVisit key={view.visit.id} route={route} session={session} onDirty={markDirty}/>:<><a href={'/pages/s03/?'+new URLSearchParams({formalSubjects:'1',studyId:route.studyId})}>查看受试者列表</a><ul className="fc-visit-list">{view.visits?.items.map(v=><li key={v.id}><strong>{v.subject.subjectId} · {v.visitPlan.name}</strong><p>{visitStatus[v.status]||'状态待核对'} · {v.scheduleState==='pending_anchor'?'等待安排':date(v.targetDate)}</p><a href={captureUrl('s09',route.studyId,{visitId:v.id})}>查看访视</a></li>)}</ul>{!view.visits?.items.length&&<p>当前研究暂无可查看访视。</p>}{view.visits?.nextCursor&&<Button disabled={session.blocked} onClick={()=>void session.more('visits')}>读取更多访视</Button>}<CaptureImport route={route} session={session} onDirty={markDirty}/></>}</Card>}{view&&pageId==='s05'&&<><div className="ui-tabs" aria-label="数据质量视图">{['总体概览','数据核查','数据问题','SDV 监督','质控规则','数据趋势','中心对比','审计轨迹','数据导出'].map((name,i)=><Button key={name} disabled={i!==2} className={i===2?'active':''}>{name}</Button>)}</div><div className="stats-row stats-6">{stats.map(name=><Card key={name} title={name}><p>暂无可核验数据</p></Card>)}</div><div className="three-col fc-charts">{['数据质量趋势','数据问题分布','各中心数据质量评分'].map(name=><Card key={name} title={name}><p>暂无可核验数据。</p></Card>)}</div><div className="main-grid"><Card title="数据问题列表"><CaptureQueries route={route} session={session} fields={schemaFields(view.capture?.assignment.formVersion.schema)??[]} target={view.query?.query.target.ref??view.capture?.response.ref} onDirty={markDirty}/></Card><div className="stack"><Card title="岐研 AI 数据质控助手"><p>暂无可核验分析。</p></Card><Card title="常用操作"><div className="ep-actions"><a href={analysisUrl(route.studyId)}>分析数据准备</a><a href={captureUrl('s09',route.studyId,route.assignmentId?{assignmentId:route.assignmentId}:{})}>查看访视与采集记录</a><a href={'/pages/s01/?'+new URLSearchParams({researchStudy:'1',studyId:route.studyId})}>返回研究概览</a></div></Card></div></div></>}{leave&&<ConfirmDialog title={session.pending?'上次操作仍待核对':'离开前保留修改'} confirmLabel="离开此页" returnFocus={leave.trigger} fallbackFocus={host.current} onCancel={()=>setLeave(null)} onConfirm={()=>{dirty.current={};allowLeave.current=true;location.assign(leave.url);}}><p>{session.pending?'未确认结果仍会保留核对标记；返回后请先核对，不能重新提交新操作。':'未保存输入只在此页保留；离开将丢失。请先暂存，或确认放弃。'}</p></ConfirmDialog>}</div></main>;
}
