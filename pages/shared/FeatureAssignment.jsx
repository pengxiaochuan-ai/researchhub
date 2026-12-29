import React,{useEffect,useState} from 'react';
import {Button} from './Components.jsx';
import FeatureAccess from './FeatureAccess.jsx';
import {assignmentOptions} from '../../src/feature-assignment.js';
import {createFormalClient} from '../../src/formal-preparation-session.js';
import {watchPreparation} from '../../src/watch-preparation.js';
import {getPlatformUser} from '../../src/platform-user.js';

function Person({label,people,selected,onChange}){
 return <label className="ep-label">{label}
  <select aria-label={label} value={selected} onChange={e=>onChange(e.target.value)}>
   <option value="">请选择</option>
   {selected&&!people.some(p=>p.id===selected)&&<option disabled value={selected}>原人选不可用</option>}
   {people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
  </select>
 </label>;
}

function identity(){
 const u=getPlatformUser();
 return u.authenticated&&u.id&&Number.isSafeInteger(u.authVersion)?JSON.stringify([u.id,u.authVersion]):null;
}

export default function FeatureAssignment(props){
 const [actor,setActor]=useState(identity);
 useEffect(()=>{
  const changed=()=>setActor(identity()),clear=()=>setActor(null);
  window.addEventListener('qiyan:user-change',changed);
  window.addEventListener('qiyan:auth-changed',clear);
  return ()=>{
   window.removeEventListener('qiyan:user-change',changed);
   window.removeEventListener('qiyan:auth-changed',clear);
  };
 },[]);
 return actor?<Assignment key={JSON.stringify([props.studyId,actor])} {...props} actor={actor}/>:<p>请先核对登录身份。</p>;
}

function Assignment({studyId,actor,setup={},patch,readOnly,statsOnly=false}){
 const [epoch,refresh]=useState(0),[data,setData]=useState(null),[error,setError]=useState(false);
 const [checking,setChecking]=useState(true);
 const [receipt,setReceipt]=useState('');
 useEffect(()=>{
  const client=createFormalClient(),controller=new AbortController();
  let loading=false;
  const current=()=>!controller.signal.aborted&&identity()===actor;
  async function read(){
   if(loading||!current())return;
   loading=true;setError(false);
   try{
    const result=await client.request('/research-studies/'+encodeURIComponent(studyId)+'/feature-personnel',{signal:controller.signal});
    if(result?.studyId!==studyId||!Array.isArray(result.collectors)||!Array.isArray(result.reviewers))throw Error();
    if(current())setData(result);
   }catch{if(current()){setError(true);setData(null);}}
   finally{loading=false;if(current())setChecking(false);}
  }
  void read();
  const stop=watchPreparation(read);
  return ()=>{stop();controller.abort();client.invalidate();};
 },[studyId,actor,epoch]);
 function recheck(action){
  setReceipt(({grant:'已补齐课题组权限。',revoke:'已撤回授权，恢复原角色。',grantAnalysis:'已开通统计分析。',revokeAnalysis:'已撤回分析补权。',grantStatistics:'已开通描述统计工具。',revokeStatistics:'已撤回本次统计工具授权。'})[action]||'');
  setChecking(true);refresh(x=>x+1);
  window.dispatchEvent(new CustomEvent('qiyan:feature-authorization',{detail:{studyId}}));
 }
 const {collectorId,reviewerId}=setup;
 const {collector,reviewer,check,ready,problem,suggestion,usable,choices}=assignmentOptions(data??{collectors:[],reviewers:[]},setup);
 const manage=data?.management;
 const members=manage&&'/pages/g03/#'+new URLSearchParams({studyGroupId:manage.studyGroupId,researchProjectId:manage.researchProjectId});
 const missingMember=collectorId&&!collector&&!check&&Array.isArray(data?.checks);
 const propose=!readOnly&&suggestion;
 const compact=(propose||ready)&&usable.length===1&&data.reviewers.length===1;
 const needsMember=missingMember||(!usable.length&&!data?.checks?.some(p=>!p.review));
 const showAccess=manage&&data.checks?.some(p=>!p.review);
 const assignment=readOnly||(compact&&ready);
 const candidates=data?.checks?.filter(p=>!p.review)??[];
 const selected=check??(candidates.length===1?candidates[0]:null);
 const person=manage?selected:data?.ownStatistics;
 const independent=p=>p?.statistics==='ready'&&p.independentReviewers?.some(id=>!reviewerId||id===reviewerId);
 const statsReady=person?independent(person):candidates.some(independent);
 const statsProblem=!statsReady&&(
  !manage?'请联系管理员核对本人统计权限及独立审核人。':
  !person&&!candidates.length?'请先添加负责统计的研究成员。':
  person?.statistics==='ready'?'需另安排一名可核对本次统计结果的审核人。':
  person?.statistics==='role'?'请先补齐研究成员的课题组分析权限。':
  person?.statistics==='available'?person.name+' 尚未开通描述统计工具。':'请核对统计工具授权与独立审核资格。');
 const title=statsOnly?(statsReady?'统计权限已就绪':'统计权限待核对'):
  ready?(statsReady?'采集、归档、提取申请、分析与独立审批权限已核对':'采集与审批权限已核对，统计权限待处理'):
  problem?'人员权限待处理':readOnly?'此版本未指定完整分工':propose?'建议分工':'请选择分工';
 return <div className="ep-assignment">
  <div className="ep-actions">
   <strong role="status">{checking?'正在核对人员…':error?'人员核对失败':title}</strong>
   <Button disabled={checking} onClick={()=>recheck()}>重新核对人员</Button>
  </div>
  {receipt&&<p role="status">{receipt}</p>}
  {error&&<p role="alert">暂时无法核对人员，已保留方案内容。请重新核对。</p>}
  {data&&!checking&&<>
   {statsProblem&&(!statsOnly||!manage||!['role','available'].includes(person?.statistics))&&(statsOnly||!problem)&&<p role="status">{statsProblem}</p>}
   {statsOnly&&statsReady&&manage&&<p>{candidates.filter(independent).map(p=>p.name).join('、')} 可计算、查看结果，{data.reviewers.filter(r=>candidates.some(p=>p.independentReviewers?.includes(r.id))).map(r=>r.name).join('、')} 可审核。</p>}
   {!statsOnly&&<>
   {problem&&<p role="alert">{problem}</p>}
   {assignment&&<p>归档与提取申请 · {collector?.name||check?.name||(collectorId?'资格待核对':'未指定')}　独立审批与放行 · {reviewer?.name||(reviewerId?'资格待核对':'未指定')}</p>}
   {!readOnly&&usable.length>0&&!compact&&<div className="ep-grid">
    <Person label="原件归档与特征申请" people={usable} selected={collectorId}
     onChange={id=>{setReceipt('');patch({collectorId:id,reviewerId:id&&id===reviewerId?'':reviewerId});}}/>
    <Person label="独立审批与放行" people={choices} selected={reviewerId} onChange={id=>{setReceipt('');patch({reviewerId:id});}}/>
   </div>}
   {propose&&<div className="ep-actions">
    <span>{suggestion.collector.name} 负责两次采集、归档和申请提取，{suggestion.reviewer.name} 独立审批与放行。</span>
    <Button primary onClick={()=>{setReceipt('');patch({collectorId:suggestion.collector.id,reviewerId:suggestion.reviewer.id});}}>采用分工</Button>
   </div>}
   {problem&&manage&&needsMember&&
    <a href={members} target="_blank" rel="noopener">核对本研究成员（新窗口）</a>}
   {problem&&!manage&&<p>请联系租户管理员核对成员及权限。</p>}
   </>}
  </>}
  {manage&&<FeatureAccess studyGroupId={manage.studyGroupId} researchProjectId={manage.researchProjectId} preparation={{checks:data.checks,blocked:!!statsProblem||(!statsOnly&&!!problem),showAccess,collectorId,statsOnly}}
   onChanged={recheck}/>}
 </div>;
}
