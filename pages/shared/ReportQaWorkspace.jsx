import {PersonalTokenQuota} from './PersonalTokenQuota.jsx';
import './report-asset-qa.css';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createAssetCatalogClient} from '../../src/research-assets-catalog-client.js';
import {createKnowledgeClient} from '../../src/knowledge-session.js';
import {makeCatalogAssetUrl} from '../../src/research-assets-catalog-session.js';
import {watchReportAccess,reportQaPath,reportQaCitationHref} from '../../src/report-asset-qa.js';
import AgentHistory,{AgentHistoryProvider} from './AgentHistory.jsx';
import {hubAiHref} from '../../src/article-ai-session.js';
import {agentQuestionError} from '../../src/agent-question.js';
import Markdown from '../../src/knowledge-reuse/components/Markdown';
import {Button} from './Components.jsx';

const missingResult=e=>e.status===404&&e.code==='ASSET_CATALOG_REPORT_RESULT_UNAVAILABLE';
const providerMessages={
 not_enabled:'AI 解读暂不可用，可免费检索原文。',
 unavailable:'AI 解读服务暂不可用，请先核对原文。',
 unsupported:'仅支持已核准合成研究的描述统计、配对和采集指标报告，可免费检索本版原文。',
 permission_required:'当前账号没有研究 AI 使用权限，可免费检索原文。',
 reconciliation_pending:'近期连续两次调用的用量待核实，本次未发起模型请求。请稍后再试或联系管理员。',
 quota_exceeded:'AI 额度不足，未生成解读。可先核对原文。',
 provider_balance:'模型服务余额不足，请联系管理员处理。可先查看报告原文。',
 unsupported_evidence:'此处原文不含可解读的汇总指标或适用范围，未调用 AI。',
 output_rejected:'AI 返回内容未通过引用或数值核对，已隐藏解读。请以原文为准。',
 request_conflict:'此前请求已登记，本次未重复生成。请核对 AI 用量。',
 outcome_unknown:'暂时无法确认上次生成结果，请先核对 AI 用量。系统不会自动重试。',
 failed:'本次解读失败，请先核对原文和 AI 用量。'
};
function ReportResult({route,result,reportKind}){
 const open=result.generated?{target:'_blank',rel:'noopener noreferrer',title:'在新标签页核对原文'}:{};
 const href=fragment=>reportQaCitationHref(route.scope,route.assetId,route.version,fragment);
 if(result.status==='no_evidence')return <p role="status">{reportKind==='paired'?'请指定表中变量和基线、复查或配对变化中的一项，再核对指标。':reportKind==='technical'?'请用原表的采集指标提问。本表不能判断个体健康状态。':'此固定版没有匹配依据。请换用报告中的指标名称。'}</p>;
 return <>
  {result.generated?<section aria-label="AI 解读">
   <h3>AI 解读</h3>
   {result.scope&&<p>{result.scope}</p>}
   {result.paragraphs.map(({sourceId,text},i)=>{
    const index=result.evidence.findIndex(f=>f.id===sourceId);
    return index<0?null:<p key={i}>{text} <a {...open} href={href(result.evidence[index])}>来源{index+1}</a></p>;
   })}
   <p>仅供合成研究流程核对。请对照原表确认数值，解读不能作为临床结论。</p>
  </section>:result.schema==='rh-report-qa-generation.v1'&&<p role="alert">{providerMessages[result.providerStatus]??providerMessages.failed}</p>}
  <section aria-label="检索到的报告依据" className="report-qa-evidence"><h3>检索到的报告依据</h3>
   {result.evidence.map((f,i)=><article key={f.id}><h4><a {...open} href={href(f)}>{'来源'+(i+1)+' · '+(f.headingPath.length?f.headingPath.join(' / '):'报告说明')+' · 原文第'+f.startLine+'–'+f.endLine+'行'}</a></h4><div className="research-asset-reading"><Markdown allowImages={false} headingOffset={2}>{f.text}</Markdown></div></article>)}
  </section>
 </>;
}
export default function ReportQaWorkspace({user,route,paused}){
 const key=JSON.stringify(['report-qa-question',user.tenantId,user.accountId,user.authVersion,route.scope,route.assetId,route.version]);
 // Do not inherit another project's in-memory history from the general chat.
 return <AgentHistoryProvider key={key} user={user}><ReportSession storageKey={key} user={user} route={route} paused={paused}/></AgentHistoryProvider>;
}
function ReportSession({storageKey,user,route,paused}){
 const api=useMemo(()=>createAssetCatalogClient({user,scope:route.scope}),[user.accountId,user.authVersion,route.scope.studyGroupId,route.scope.researchProjectId]);
 const historyClient=useMemo(()=>createKnowledgeClient({scope:()=>route.scope}),[route.scope.studyGroupId,route.scope.researchProjectId]);
 const [question,setQuestion]=useState(()=>{try{return sessionStorage.getItem(storageKey)??'';}catch{return'';}});
 const [status,setStatus]=useState(null),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(''),[tick,setTick]=useState(0);
 const active=useRef(0),pending=useRef(null),revision=useRef(null);
 const receiptKey=storageKey+'-pending';
 const [attempt,setAttempt]=useState(()=>{
  try{
   const item=JSON.parse(sessionStorage.getItem(receiptKey));
   if(typeof item?.revision==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(item.requestKey))return {requestKey:item.requestKey,revision:item.revision,answered:item.answered===true,lookupDisabled:item.lookupDisabled===true};
  }catch{}
  return null;
 });
 function remember(item){
  setAttempt(item);
  try{
   if(item)sessionStorage.setItem(receiptKey,JSON.stringify({requestKey:item.requestKey,revision:item.revision,answered:item.answered===true,lookupDisabled:item.lookupDisabled===true}));
   else sessionStorage.removeItem(receiptKey);
  }catch{}
 }
 const last=status?.canSearch&&status.accessRevision&&attempt?.revision===status.accessRevision?attempt:null;
 const receipt=last&&!last.answered?last:null;
 useEffect(()=>{
  if(paused||!result||!status?.canSearch)return;
  let cancelled=false,checking=false;
  const timer=setInterval(async()=>{
   if(document.hidden||checking||pending.current)return;
   checking=true;
   const token=active.current;
   try{
    const v=await api.get(reportQaPath(route.assetId,route.version));
    if(v.canSearch&&v.accessRevision===revision.current&&v.validForMs>0)return;
   }catch{/* Hide the interpretation until access is verified again. */}
   finally{checking=false;}
   if(!cancelled&&active.current===token){active.current++;setStatus(null);setTick(x=>x+1);}
  },30000);
  return()=>{cancelled=true;clearInterval(timer);};
 },[result,paused,!!status?.canSearch,api,route.assetId,route.version]);
 useEffect(()=>{try{sessionStorage.setItem(storageKey,question);}catch{}},[storageKey,question]);
 useEffect(()=>{const leave=e=>{if(question.trim()||pending.current){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',leave);return()=>window.removeEventListener('beforeunload',leave);},[question]);
 useEffect(()=>watchReportAccess(()=>{
  active.current++;setStatus(null);setTick(x=>x+1);
 }),[]);
 useEffect(()=>{
  const token=++active.current;let expiry;setStatus(null);setError('');
  function discard(){pending.current=null;setBusy('');setResult(null);revision.current=null;}
  if(paused)return;
  api.get(reportQaPath(route.assetId,route.version)).then(v=>{
   if(token!==active.current)return;
   // Focus and citation checks must never trigger another paid request.
   if(!v.canSearch||!v.accessRevision||v.accessRevision!==revision.current)discard();
   if(v.canSearch&&Number.isFinite(v.validForMs)){
    if(v.validForMs<=0){discard();remember(null);setStatus({...v,canSearch:false,canGenerate:false});return;}
    // Either grant may expire while this tab stays in the foreground.
    expiry=setTimeout(()=>{
     if(token!==active.current)return;
     active.current++;discard();setStatus(null);setTick(x=>x+1);
    },v.validForMs);
   }
   if(!v.canSearch||attempt&&attempt.revision!==v.accessRevision)remember(null);
   revision.current=v.accessRevision;setStatus(v);
  }).catch(e=>{if(token===active.current){if([401,403,409].includes(e.status)){discard();remember(null);}setError(e.message);}});
  return()=>{clearTimeout(expiry);active.current++;};
 },[api,route.assetId,route.version,paused,tick]);
 async function run(operation){
  const generate=operation==='generate',check=operation==='charge',restore=operation==='result';
  if(restore&&(!last||last.lookupDisabled))return;
  if(check&&!receipt||generate&&receipt&&(!receipt.state||receipt.state==='started'))return;
  if(pending.current||paused||!status?.canSearch||generate&&!status.canGenerate)return;
  const validation=!check&&agentQuestionError(question);if(validation){setError(validation);return;}
  const marker=Symbol(operation),body=check?{requestKey:receipt.requestKey}:{question};
  // Result retrieval uses the original key and question. Never fall back to /generate.
  if(restore)body.requestKey=last.requestKey;
  if(generate){
   body.requestKey=crypto.randomUUID();
   remember({requestKey:body.requestKey,revision:status.accessRevision});
  }
  pending.current=marker;setBusy(operation);setError('');if(!check)setResult(null);
  try{
   const post=name=>api.post(reportQaPath(route.assetId,route.version,'/'+name),body);
   let response;
   try{response=await post(operation);}
   catch(e){
    // A dropped response is not permission to repeat a chargeable POST.
    if(!generate||e.status&&![502,503,504].includes(e.status))throw e;
    response={schema:'rh-report-qa-wait.v1',state:'pending'};
   }
   const deadline=performance.now()+240000;
   while((generate||restore)&&response?.schema==='rh-report-qa-wait.v1'&&response.state==='pending'){
    if(pending.current!==marker)return;
    if(performance.now()>=deadline)throw Error('REPORT_WAIT_TIMEOUT');
    try{response=await post('result');}
    catch(e){
     if(missingResult(e)||[401,403,409].includes(e.status))throw e;
     throw Error('REPORT_RESULT_UNKNOWN');
    }
   }
   if(pending.current!==marker)return;
   if(check){setAttempt({...receipt,state:response.state,totalTokens:response.totalTokens,reservedTokens:response.reservedTokens});return;}
   if((generate||restore)&&response.generated===true){
    remember({requestKey:body.requestKey,revision:status.accessRevision,answered:true});
   }else if(generate&&!['provider_balance','outcome_unknown','failed','request_conflict','output_rejected'].includes(response.providerStatus))remember(null);
   setResult(response);
  }catch(e){
   if(pending.current!==marker)return;
   if((generate||restore)&&missingResult(e)){
    // Preserve the exact pending billing key, including after a lost /generate response.
    // Losing the temporary answer neither voids the charge nor authorizes a retry.
    const previous=restore?last:{requestKey:body.requestKey,revision:status.accessRevision};
    remember({...previous,lookupDisabled:true});
    setError(previous.answered?'上次解读已过期或不可用。未重新生成。':'上次解读已过期或不可用。未重新生成，请先核对上次用量。');
    return;
   }
   if(generate&&e.status>=400&&e.status<500&&![408,409].includes(e.status))remember(null);
   if([401,403,409].includes(e.status)&&!e.code?.includes('CAPACITY')){
    revision.current=null;remember(null);setResult(null);setStatus(null);setError(e.message+' 请重新核对报告权限和来源。');
   }else if(restore){
    setError('暂未找回上次解读，可能已过期或连接中断。未重新生成或扣费。');
   }else if(generate&&(!e.status||e.status>=500))setError(providerMessages.outcome_unknown);
   else setError(e.message+' 问题已保留。');
  }finally{if(pending.current===marker){pending.current=null;setBusy('');}}
 }
 const disabled=paused||Boolean(busy)||!status?.canSearch||[...question.trim()].length<2;
 const again=last||result?.generated||result?.providerStatus==='request_conflict';
 return <div className="workspace report-qa-workspace"><section className="conversationList" aria-label="会话列表"><button className="newChat" onClick={()=>location.assign(hubAiHref(null,null,route.scope))}>＋ 新建对话</button><AgentHistory client={historyClient} paused={paused} /></section>
  <section className="chat" aria-label="科研 Agent 对话"><div className="thread">
   <p><a href={makeCatalogAssetUrl(route.scope,route.assetId,route.version)}>返回报告资产</a></p>
   <h2>{status?.title??'本研究报告问答'} · 资产第{route.version}版</h2>
   {status?.canSearch&&Number.isSafeInteger(status.sourceReportVersion)&&status.sourceReportVersion>0&&<p>问答依据为原报告固定第{status.sourceReportVersion}版</p>}
   {error&&<p role="alert">{error}</p>}
   {!status&&!error&&<p role="status">正在核对报告与用途许可…</p>}
   {status&&!status.canSearch&&<p role="status">当前报告用途尚未启用、已撤销或到期，请返回报告核对。</p>}
   {status?.canSearch&&<p>{status.canGenerate?'解读只说明本版合成报告的指标含义和使用限制。生成消耗 AI 额度，检索原文免费。':providerMessages[status.providerStatus]??providerMessages.not_enabled}</p>}
   {last&&!last.lookupDisabled&&!paused&&!result&&busy!=='generate'&&<Button disabled={Boolean(busy)||!question.trim()} onClick={()=>void run('result')}>{busy==='result'?'正在核对…':'找回上次解读（不计费）'}</Button>}
   {receipt&&!paused&&busy!=='generate'&&<section aria-label="上次生成用量">
    <p role="status">{receipt.state==='settled'?'上次已结算 '+receipt.totalTokens+' Token。用量记录无法还原解读。':
     receipt.state==='reconciliation_required'?'上次生成待对账，已预留 '+receipt.reservedTokens+' Token，实际用量尚未确认。请联系管理员核对，重新生成会另计用量。':
     receipt.state==='started'?'上次生成已开始，尚未查到结算。请稍后核对，避免重复付费。':
     receipt.state==='unknown'?'暂未查到上次结算，仍可能产生用量。建议稍后再核对。':
     '上次未取得可用解读，请先核对用量。系统不会自动重新生成。'}</p>
    {receipt.state!=='settled'&&<Button disabled={Boolean(busy)} onClick={()=>void run('charge')}>{busy==='charge'?'正在核对…':'核对上次用量'}</Button>}
   </section>}
   {result&&status?.canSearch&&!paused&&<ReportResult route={route} result={result} reportKind={status.reportKind}/>}
  </div><div className="composer"><PersonalTokenQuota running={busy==='generate'||busy==='charge'}/><form onSubmit={e=>{e.preventDefault();void run('search');}}>
   <label htmlFor="report-qa-question">研究问题</label>
   <textarea id="report-qa-question" rows={3} maxLength={8000} readOnly={Boolean(busy)} value={question} onChange={e=>{if(last&&!last.lookupDisabled)remember(last.answered?null:{...last,lookupDisabled:true});setQuestion(e.target.value);setResult(null);setError('');}} placeholder={status?.reportKind==='paired'?'例如：请解释配对变化的样本标准差':status?.reportKind==='technical'?'例如：请解释采集指标的均值':'例如：请解释样本标准差'} disabled={paused||Boolean(busy)}/>
   <div className="composerTools">
    {status?.canGenerate&&(!receipt||receipt.state&&receipt.state!=='started'||busy==='generate')&&<Button primary disabled={disabled} onClick={()=>void run('generate')}>{busy==='generate'?'正在生成…':again?'重新生成（另计费）':'生成解读'}</Button>}
    <Button type="submit" primary={!status?.canGenerate} disabled={disabled}>{busy==='search'?'正在检索…':'检索报告依据'}</Button>
    <Button disabled={paused||Boolean(busy)} onClick={()=>setTick(x=>x+1)}>重新核对</Button>
   </div></form></div></section>
 </div>;
}
