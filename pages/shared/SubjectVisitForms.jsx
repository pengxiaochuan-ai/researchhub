import React,{useEffect,useState} from 'react';
import {captureUrl} from '../../src/formal-capture-session.js';
import {getPlatformUser} from '../../src/platform-user.js';

// Only read one visit at a time. The capture endpoint rechecks access to that visit.
export default function SubjectVisitForms({client,identity,studyId,subjectId,visitId}){
 const [rows,setRows]=useState(null);
 useEffect(()=>{
  let epoch=0;
  async function read(){
   const t=++epoch;
   setRows(null);
   try{
    const {visit}=await client.request('/research-studies/'+encodeURIComponent(studyId)+'/visits/'+encodeURIComponent(visitId));
    const user=getPlatformUser();
    if(epoch!==t||!user.authenticated||user.id+':'+user.authVersion!==identity)return;
    if(visit?.id!==visitId||visit.subject?.id!==subjectId)throw Error();
    const titles=new Map(visit.visitPlan.requirements.filter(r=>r.kind==='form_response').map(r=>[r.config.formVersionId,r.name]));
    setRows(visit.assignments.map(a=>({
     id:a.id,title:titles.get(a.formVersionId)||'查看表单',
     status:({submitted:'已提交',draft:'填写中',assigned:'已分配',cancelled:'已取消'})[a.status]||'查看记录'
    })));
   }catch{if(epoch===t)setRows(false);}
  }
  void read();
  window.addEventListener('focus',read);
  return()=>{epoch++;window.removeEventListener('focus',read);};
 },[identity,studyId,subjectId,visitId,client]);
 if(rows===null)return <p role="status">正在读取本次表单…</p>;
 if(!rows)return <p role="alert">无法读取表单，请进入访视核对。</p>;
 if(!rows.length)return <p>本次访视尚未分配表单。</p>;
 return <ul className="sw-visit-forms">{rows.map(a=><li key={a.id}>
  <a href={captureUrl('s09',studyId,{visitId,assignmentId:a.id})}>{a.title}</a> · {a.status}
 </li>)}</ul>;
}
