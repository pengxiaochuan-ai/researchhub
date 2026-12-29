import React,{useEffect,useState} from 'react';
import {subjectUrl} from '../../src/research-subjects-session.js';
import {analysisUrl} from '../../src/formal-analysis-session.js';
import {captureUrl} from '../../src/formal-capture-session.js';
import {createResearchProjectsClient} from '../../src/research-projects-session.js';
import './subject-navigation.css';

export function SubjectNavigation({studyId,active,capabilities,identity,title,visitId,assignmentId,subjectId}){
 const [info,setInfo]=useState(null);
 useEffect(()=>{
  if(capabilities||!identity)return;
  const client=createResearchProjectsClient();
  let valid=true;
  client.request('/research-studies/'+encodeURIComponent(studyId)+'/subjects?limit=1').then(r=>{
   if(valid)setInfo({identity,studyId,capabilities:r.capabilities,title:r.studyTitle});
  }).catch(()=>{if(valid)setInfo(null);});
  return ()=>{valid=false;client.invalidate();};
 },[studyId,identity,!!capabilities]);
 const current=info?.identity===identity&&info?.studyId===studyId?info:null;
 const can=capabilities??current?.capabilities;
 if(!can?.canRead)return null;
 const directory=subjectUrl('s03',studyId);
 const detail=subjectId?subjectUrl('s04',studyId,subjectId,visitId):null;
 const context=visitId?{visitId,assignmentId}:{};
 const tabs=[
  ['list','受试者列表',directory,true],
  ['enrollment','入组管理',(detail??directory)+'#enrollment',can.canExecute],
  ['follow','随访管理',detail&&!visitId?detail+'#visits':captureUrl('s09',studyId,active==='follow'?{}:context),can.canExecute],
  ['safety','不良事件',(detail??directory)+'#safety',can.canReadSafety],
  ['quality','数据质控',captureUrl('s05',studyId,context),can.canExecute],
  ['analysis','统计分析',analysisUrl(studyId),can.canAnalyze]
 ];
 return <div className="subject-nav">
  <div className="subject-nav-context"><strong>受试者管理</strong>{(title??current?.title)&&<span>{title??current?.title}</span>}</div>
  <nav aria-label="受试者管理">{tabs.map(([key,name,url,visible])=>(visible||active===key)&&
   <a key={key} href={url} aria-current={active===key?'page':undefined}>{name}</a>)}</nav>
 </div>;
}
