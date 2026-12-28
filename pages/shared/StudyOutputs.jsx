import React,{useEffect,useState} from 'react';
import {Button} from './Components.jsx';
import {getPlatformUser} from '../../src/platform-user.js';
import {createResearchProjectsClient} from '../../src/research-projects-session.js';
import {createAssetCatalogClient} from '../../src/research-assets-catalog-client.js';
import {assetRegistrationHeaders} from '../../src/research-assets-registration.js';
import {analysisOutput,assetOutput,assetSummary,planOutput,reportOutput,verifyStage} from '../../src/study-outputs.js';
import './study-outputs.css';

const labels={runs:'分析结果',reports:'研究报告',assets:'科研资产'};
export default function StudyOutputs({studyId,scope,capabilities}){
 const {id:actor,authVersion,authenticated}=getPlatformUser();
 if(!authenticated||!actor||!scope)return null;
 const analysis=capabilities?.canReadAnalysis===true,reports=capabilities?.canReadReports===true;
 // Drop previous links synchronously even if the replacement request is slow.
 const key=JSON.stringify([studyId,scope.studyGroupId,scope.researchProjectId,actor,authVersion,analysis,reports]);
 return <OutputList key={key} studyId={studyId} scope={scope} actor={actor} authVersion={authVersion} analysis={analysis} reports={reports}/>;
}

function OutputList({studyId,scope:{studyGroupId,researchProjectId},actor,authVersion,analysis,reports}){
 const [data,setData]=useState({});
 const [version,setVersion]=useState(0);
 const keys=Object.keys(labels).filter(key=>key==='runs'?analysis:key==='reports'?reports:true);
 const busy=keys.some(key=>!data[key]);
 useEffect(()=>{
  const scope={studyGroupId,researchProjectId};
  let active,timer;
  function reset(){
   clearTimeout(timer);
   active?.abort();
   setData({});
  }
  function refresh(){
   reset();
   if(document.hidden)return;
   const controller=new AbortController(),{signal}=controller;
   active=controller;
   const client=createResearchProjectsClient();
   const read=path=>client.request('/research-studies/'+studyId+'/analysis/'+path,{signal});
   async function load(key,get){
    let item;
    try{item=await get();}
    catch(e){
     if(signal.aborted)return;
     if(e.status===401){
      reset();window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));return;
     }
     item=[403,404].includes(e.status)?{text:'当前不可查看'}:{text:'暂时无法核对',failed:true};
    }
    if(!signal.aborted)setData(old=>({...old,[key]:item}));
   }
   async function stage(){
    if(!analysis||!reports)return null;
    const combined=createResearchProjectsClient({fetchImpl:(url,init)=>fetch(url,{...init,headers:{
     ...init.headers,...assetRegistrationHeaders({accountId:actor,authVersion}),
     'X-Study-Group-Id':studyGroupId,'X-Research-Project-Id':researchProjectId
    }})});
    const result=await combined.request('/research-studies/'+studyId+'/stage-outputs',{signal});
    if(result.separate===true)return null;
    return verifyStage(result,studyId,scope,actor,authVersion);
   }
   const combined=stage();
   async function section(key,readSingle){
    const result=await combined;
    if(signal.aborted)throw signal.reason;
    if(!result)return readSingle();
    const part=result[key];
    if(!part||part.restricted)throw Object.assign(Error('当前不可查看'),{status:403});
    if(part.failed)throw Error('读取失败');
    return part;
   }
   if(analysis)void load('runs',async()=>analysisOutput(await section('runs',()=>read('runs?view=overview')),studyId)
     ??planOutput(await read('plans?limit=2'),studyId));
   if(reports)void load('reports',async()=>reportOutput(await section('reports',()=>read('reports?view=overview')),studyId));
   void load('assets',async()=>{
    const value=await section('assets',()=>{
     const catalog=createAssetCatalogClient({scope,user:{accountId:actor,authVersion},
      fetchImpl:(url,init)=>fetch(url,{...init,signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])})});
     return catalog.get('/research-assets/catalog?pageSize=5');
    });
    return await combined?assetSummary(value,scope):assetOutput(value,scope);
   });
  }
  function resume(){
   reset();
   if(!document.hidden)timer=setTimeout(refresh,80);
  }
  function restore(e){if(e.persisted)resume();}
  refresh();
  window.addEventListener('focus',resume);
  window.addEventListener('pageshow',restore);
  window.addEventListener('pagehide',reset);
  document.addEventListener('visibilitychange',resume);
  return ()=>{
   clearTimeout(timer);active?.abort();
   window.removeEventListener('focus',resume);
   window.removeEventListener('pageshow',restore);
   window.removeEventListener('pagehide',reset);
   document.removeEventListener('visibilitychange',resume);
  };
 },[studyId,studyGroupId,researchProjectId,actor,authVersion,analysis,reports,version]);
 return <section className="rs-panel rs-outputs" aria-label="阶段成果">
  <div className="rs-heading"><h2>阶段成果</h2>
   <Button disabled={busy} onClick={()=>{setData({});setVersion(n=>n+1);}}>{keys.some(k=>data[k]?.failed)?'重新核对成果':'刷新成果'}</Button>
  </div>
  <div className="rs-results" aria-live="polite" aria-busy={busy}>
   {keys.map(key=>{
    const row=data[key];
    const content=<><span>{labels[key]}</span><strong>{row?.text??'正在核对…'}</strong></>;
    return row?.href?<a key={key} href={row.href}>{content}</a>:<div key={key}>{content}</div>;
   })}
  </div>
 </section>;
}
