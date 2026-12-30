import {subjectUrl} from '../../src/research-subjects-session.js';
import {formalUrl} from '../../src/formal-preparation-session.js';
import {SubjectNavigation} from './SubjectNavigation.jsx';
import {rawMetrics,rawMetric,rawVersions,rawLabel} from '../../src/raw-technical-analysis.js';
import {createCaptureClient} from '../../src/formal-capture-session.js';
import FullStudyModeGate from './FullStudyModeGate.jsx';
import FullStudyAnalysisWorkspace from './FullStudyAnalysisWorkspace.jsx';
import AnalysisStartControl from './AnalysisStartControl.jsx';
import useAnalysisStart from './useAnalysisStart.js';
import {methodsUrl} from '../../src/formal-methods-session.js';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import useFormalAnalysis from './useFormalAnalysis.js';
import {analysisReleaseChoice,releasedSubjectLabels,analysisBaseline,hasForm,pairedCode,pairedLabel,pairedVersions,readAnalysisRoute,analysisUrl,validAnalysisDefinition,canReleaseAnalysis,displayAnalysisCell,syntheticPlanVersions} from '../../src/formal-analysis-session.js';
import {studyDataHref} from '../../src/study-data-navigation.js';
import './subject-data.css';
import {analysisOptions,displayField} from '../../src/analysis-form-options.js';
import {captureUrl} from '../../src/formal-capture-session.js';
import {visitStatus} from './CaptureVisit.jsx';
import './workflow-pages.css';
import './research-execution-preparation.css';
import './formal-capture.css';
import './formal-analysis.css';
import FeaturePairs from './FeaturePairs.jsx';
const date=v=>Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('zh-CN'):'时间暂不可核对';
const types={number:'数值',integer:'整数',boolean:'是/否',text:'文本',select:'选项'};
const approval={approved:'已批准',revoked:'已撤销'};
const label=(configuration,v)=>{
 const metric=v.modality&&rawMetric(v);
 if(metric)return {form:metric.scope,field:metric.label};
 const form=configuration.forms.find(f=>f.id===v.formVersionId),field=displayField(form,v);return {form:form?form.name+' · 第'+form.versionNumber+'版':'固定表单暂不可核对',field:field?.label||'固定字段暂不可核对'};};
function RawSource({cell,studyId,visitId,modality}){
 const {source}=cell,a=source.acquisition;
 const sampleUnits={video:'帧',tongue:'像素',eeg:'个采样值',audio:'个采样值'};
 return <>
  <a href={captureUrl('s09',studyId,{visitId})+'#capture-files'}>回看本次访视原件</a>
  <details><summary>测量依据</summary>
   <p>测量时间：{date(source.at)}</p>
   <p>{a.samples} {sampleUnits[modality]}
    {a.width&&a.height?` · ${a.width} × ${a.height}`:null}
    {a.channels?` · ${a.channels} 通道`:null}{a.sampleRateHz?` · ${a.sampleRateHz} Hz`:null}
    {a.bitsPerSample?` · ${a.bitsPerSample} 位`:null}{a.frameRate?` · ${a.frameRate} 帧/秒`:null}
    {a.epochCount?` · ${a.epochCount} 段`:null}
   </p><p>测量版本：{source.version}</p>
   <p>原件摘要：{source.sha256}</p><p>登记编号：{source.registrationId}</p>
  </details>
 </>;
}
const rawMetricLabels={audio:'语音',eeg:'脑电',tongue:'舌图',video:'视频'};
function protocolLabel(protocol){
 if(!protocol)return '固定研究方案';
 return [protocol.title||'研究方案','第'+protocol.versionNumber+'版',protocol.status==='superseded'?'历史方案':''].filter(Boolean).join(' · ');
}
function NewPlan({route,session,onDirty}){
 const c=session.view.configuration,protocols=c.protocols.filter(p=>p.status==='executing'&&analysisBaseline(p.visitPlans));
 const [prefill,setPrefill]=useState(!!route.rawSubjectId);
 const [raw,setRaw]=useState(prefill),[metricKey,setMetricKey]=useState('');
 const metrics=prefill?rawMetrics.filter(m=>m.variable.modality===route.rawModality):rawMetrics;
 const metric=raw&&(metrics.length===1?metrics[0]:metrics.find(m=>m.variable.key===metricKey));
 const [protocolId,setProtocolId]=useState(route.rawProtocolVersionId??(protocols.length===1?protocols[0].id:'')),[keys,setKeys]=useState([]),[selected,setSelected]=useState([]),[query,setQuery]=useState(''),[page,setPage]=useState(null),[searching,setSearching]=useState(false),[issue,setIssue]=useState(''),[reason,setReason]=useState(''),[synthetic,setSynthetic]=useState(false),[confirm,setConfirm]=useState(null),epoch=useRef(0),panel=useRef(null);
 const protocol=protocols.find(p=>p.id===protocolId),baseline=analysisBaseline(protocol?.visitPlans),forms=c.forms.filter(f=>hasForm(baseline,f.id));
 const [laterId,setLaterId]=useState('');
 const candidates=(protocol?.visitPlans??[]).filter(v=>pairedCode(v.code)&&v.sequence>baseline?.sequence&&!v.allowRepeat&&
  analysisOptions({forms,protocol,baseline,later:v}).all.length>0);
 const later=!raw&&candidates.find(v=>v.id===laterId),fieldLimit=later?10:30;
 const {all:fields,totals,items,defaults}=analysisOptions({forms,outcomes:c.outcomes,protocol,baseline,later});
 const fieldScope=JSON.stringify([fields.map(f=>f.key),defaults.map(f=>f.key)]);
 const choice=({form,field,key,roles})=><label key={key} className="fa-choice">
  <input type="checkbox" disabled={keys.length>=fieldLimit&&!keys.includes(key)} checked={keys.includes(key)}
   onChange={e=>{setSynthetic(false);setKeys(old=>e.target.checked?[...old,key]:old.filter(k=>k!==key));}}/>
  <span>{field.label} · {form.name}第{form.versionNumber}版 · {types[field.type]}{field.unit?' · '+field.unit:' · 单位未声明'}
   {roles?.map(role=><strong key={role}> · {role}</strong>)}</span>
 </label>;
 useEffect(()=>{
  setKeys(defaults.length>fieldLimit?[]:defaults.map(f=>f.key));setSelected([]);setSearching(false);setIssue('');setConfirm(null);setSynthetic(false);
  epoch.current++;
  if(!prefill)return;
  panel.current.open=true;
  panel.current.scrollIntoView({block:'start'});
  if(!baseline){setIssue('原件对应的方案未启用或没有唯一、不可重复的基线访视，请由方案负责人核对。');return;}
  void select({id:route.rawSubjectId},true);
 },[protocolId,fieldScope,fieldLimit,laterId,raw,prefill]);
 function cancelPrefill(){
  epoch.current++;setPrefill(false);setMetricKey('');setIssue('');setPage(null);setQuery('');
  if(!protocol)setProtocolId('');
  history.replaceState(null,'',analysisUrl(route.studyId));
 }

 useEffect(()=>{onDirty('newPlan',!!reason||selected.length>0||synthetic);return()=>onDirty('newPlan',false);},[reason,selected,synthetic,onDirty]);
 useEffect(()=>()=>{epoch.current++;},[]);
 async function search(cursor){if(!protocol||searching||session.blocked)return;const token=++epoch.current;setSearching(true);setIssue('');try{if(!/^[-A-Za-z0-9_]{0,64}$/.test(query))throw Error('请使用受试者编号中的字母、数字、横线或下划线搜索。');const value=await session.request('/research-studies/'+route.studyId+'/subjects?'+new URLSearchParams({query,analysisProtocolId:protocolId,limit:'20',...(cursor?{cursor}:{})}));if(token!==epoch.current)return;if(!Array.isArray(value.items)||value.items.some(s=>typeof s.id!=='string'||typeof s.subjectId!=='string')||cursor&&(value.nextCursor===cursor||value.items.some(s=>page?.items.some(p=>p.id===s.id))))throw Error('受试者列表暂不可核对，请重新搜索。');setPage(cursor?{...value,items:[...page.items,...value.items]}:value);}catch(e){if(token===epoch.current&&!e.stale)setIssue(e.message);}finally{if(token===epoch.current)setSearching(false);}}
 async function select(s,fromVisit=false){if(selected.some(x=>x.id===s.id)||selected.length>=3||session.blocked&&!fromVisit)return;const token=++epoch.current;setSearching(true);setIssue('');try{const value=await session.request('/research-studies/'+route.studyId+'/subjects/'+s.id);if(token!==epoch.current)return;const matches=plan=>value.visits?.filter(v=>v.protocolVersionId===protocolId&&v.visitPlanId===plan.id)??[];
 const baselineVisits=matches(baseline);
 if(value.subject?.id!==s.id||typeof value.subject.subjectId!=='string'||!value.subject.subjectId||!fromVisit&&value.subject.subjectId!==s.subjectId||value.enrollment?.protocolVersionId!==protocolId||baselineVisits.length!==1)
  throw Error('该受试者未匹配到唯一的基线访视，请先核对入组与访视。');
 const complete=visits=>visits.length===1&&visits[0].status==='completed'&&visits[0].scheduleState==='scheduled';
 if(raw&&!complete(baselineVisits))throw Error('请先完成该受试者的基线访视，再分析原件测量结果。');
 if(later&&(!complete(baselineVisits)||!complete(matches(later))))throw Error('请先完成该受试者的基线和复查访视，再纳入配对分析。');
 setSynthetic(false);setSelected(old=>old.some(x=>x.id===s.id)?old:[...old,{id:s.id,subjectId:value.subject.subjectId}]);}catch(e){if(token===epoch.current&&!e.stale)setIssue(e.message);}finally{if(token===epoch.current)setSearching(false);}}
 function definition(){return {schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',method:'descriptive',statisticalUnit:'subject',protocolVersionId:protocolId,visitCode:'BASELINE',subjectIds:selected.map(s=>s.id),variables:raw?(metric?[metric.variable]:[]):fields.filter(f=>keys.includes(f.key)).map(({variable},i)=>({key:'v'+(i+1),...variable})),...(raw?{...rawVersions,sourceKind:'raw_technical'}:later?{...pairedVersions,pairedVisitCode:later.code}:syntheticPlanVersions),reason:reason.trim()};}
 const ready=!!protocol&&synthetic&&(!prefill||selected.some(s=>s.id===route.rawSubjectId))&&validAnalysisDefinition(definition(),{draft:true});
 const shortfall=page&&!query&&!page.nextCursor&&!raw?3-page.items.length:0;
 return <details className="fa-create" ref={panel} onToggle={e=>{
  if(e.currentTarget.open&&!prefill&&!page&&!query&&!issue)void search();
 }}><summary>新建合成分析计划</summary>{prefill&&<p>来自访视的选择 · {rawMetricLabels[route.rawModality]} <Button disabled={session.blocked} onClick={cancelPrefill}>取消带入</Button></p>}
 {prefill&&!protocol&&issue&&<p className="ep-error" role="alert">{issue}</p>}
 {protocols.length>0&&<p>{raw?'原件分析需 1 至 3 人':'表单分析需同版 3 人'}，仅限合成数据。</p>}{!protocols.length?<p role="status">{c.protocols.some(p=>p.status==='executing')?'当前方案未指定唯一、不可重复的基线访视。请联系方案负责人核对。已有访视不会自动改作基线。':'暂无可用的执行中方案，请先核对审核和启用状态。'} <a href={formalUrl('s11',route.studyId)}>查看执行准备</a></p>:<><label className="ep-label">研究方案<select aria-label="分析研究方案" value={protocolId} disabled={session.blocked||searching||prefill} onChange={e=>{setLaterId('');setProtocolId(e.target.value);setPage(null);setQuery('');}}><option value="">请选择</option>{protocols.map(p=><option key={p.id} value={p.id}>{p.title||'研究方案'} · 第{p.versionNumber}版</option>)}</select></label>{protocol&&<>
 <p>基线 · {baseline.name}</p>
 {shortfall>0&&<p role="status">本版方案已入组 {page.items.length} 人，合成表单分析还需 {shortfall} 人。
 {page.capabilities?.canExecute&&<a href={subjectUrl('s03',route.studyId)+'#enrollment'}>查看入组管理</a>}</p>}
 <label className="ep-label">数据来源<select aria-label="分析数据来源" value={raw?'raw':'forms'} disabled={session.blocked||searching||prefill} onChange={e=>{setLaterId('');setMetricKey('');setRaw(e.target.value==='raw');}}>
   <option value="forms">访视表单</option><option value="raw">基线原件技术测量</option>
 </select></label>
 {!raw&&candidates.length>0&&<label className="ep-label">分析时点<select aria-label="分析时点" value={laterId} onChange={e=>setLaterId(e.target.value)} disabled={session.blocked||searching}><option value="">仅基线</option>{candidates.map(v=><option value={v.id} key={v.id}>基线与{v.name}配对（{v.code}）</option>)}</select></label>}
 {later&&<p>逐人计算复查减基线。两次访视都要完成，任一端缺值时该差值记为缺失。仅比较两次访视中同版量表的总分或共同数值字段。</p>}
 {raw?<>
  <label className="ep-label">采集指标<select aria-label="采集指标" disabled={session.blocked} value={metric?.variable.key??''} onChange={e=>{setMetricKey(e.target.value);setSynthetic(false);}}>
   {metrics.length>1&&<option value="">请选择一项指标</option>}
   {metrics.map(m=><option key={m.variable.key} value={m.variable.key}>{m.label}</option>)}
  </select></label>
  {metric&&<p>{metric.scope} · 单位：{metric.variable.unit}</p>}
  <p>每人须有一份可核对的同类基线原件。只分析采集情况，不用于临床判断。</p>
 </>:<fieldset disabled={session.blocked}><legend>分析字段{fields.length>fieldLimit&&`（已选 ${keys.length} 项，最多 ${fieldLimit} 项）`}</legend>
  {totals.length>0&&<><strong>量表总分</strong>{totals.map(choice)}
   {items.length>0&&<details><summary>逐项字段（已选 {items.filter(f=>keys.includes(f.key)).length} 项）</summary>{items.map(choice)}</details>}
  </>}
  {!totals.length&&(items.length?items.map(choice):<p>该访视暂无可用的量表总分或分析字段。</p>)}
 </fieldset>}<p>已选择{selected.length} / 3名受试者。</p>

 {selected.length>0&&<ul>{selected.map(s=><li key={s.id}>{s.subjectId} {prefill&&s.id===route.rawSubjectId?'（来自本次访视）':<Button disabled={session.blocked||searching} onClick={()=>{setSynthetic(false);setSelected(old=>old.filter(x=>x.id!==s.id));}}>移除此受试者</Button>}</li>)}</ul>}<div className="fa-search"><label className="ep-label">受试者编号<input aria-label="分析受试者编号" value={query} disabled={session.blocked||searching} onChange={e=>{epoch.current++;setSearching(false);setQuery(e.target.value);setPage(null);}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void search();}}}/></label><Button disabled={session.blocked||searching} onClick={()=>void search()}>搜索受试者</Button></div>{issue&&<p className="ep-error" role="alert">{issue}</p>}{searching&&<p role="status">正在核对受试者…</p>}{page&&<><ul className="fa-candidates">{page.items.map(s=><li key={s.id}><span>{s.subjectId}</span><Button disabled={session.blocked||searching||selected.length>=3||selected.some(x=>x.id===s.id)} onClick={()=>void select(s)}>{selected.some(x=>x.id===s.id)?'已选择':'选择受试者'}</Button></li>)}</ul>{!page.items.length&&shortfall<=0&&<p>本版方案中没有匹配的已入组受试者。</p>}{page.nextCursor&&<Button disabled={session.blocked||searching} onClick={()=>void search(page.nextCursor)}>查看更多受试者</Button>}</>}<label className="ep-label">选择范围与分析目的<textarea aria-label="分析计划理由" value={reason} maxLength={5000} disabled={session.blocked} onChange={e=>setReason(e.target.value)}/></label><label className="fa-choice"><input aria-label="确认合成分析范围" type="checkbox" checked={synthetic} disabled={session.blocked} onChange={e=>setSynthetic(e.target.checked)}/><span>已核对所选数据均为合成数据，本计划仅用于合成研究。</span></label><Button primary disabled={session.blocked||searching||!ready} onClick={()=>setConfirm({trigger:document.activeElement,definition:definition()})}>提交分析计划</Button></>}</>}{confirm&&<ConfirmDialog title="提交此合成分析计划？" danger={false} confirmLabel="确认提交计划" returnFocus={confirm.trigger} fallbackFocus={panel.current} onCancel={()=>setConfirm(null)} onConfirm={()=>{const d=confirm.definition;setConfirm(null);void session.send('submit',{definition:d});}}><p>将以「{baseline?.name}」为基线，固定所选{selected.length}名受试者、{raw?metric.label:later?'基线与'+later.name+'的配对变化（复查减基线）':'基线字段映射'}及合成分析目的，提交后由有权人员审批。</p><p>{selected.map(s=>s.subjectId).join('、')}</p></ConfirmDialog>}</details>;
}
function confirmedSnapshot(start,plan){
 const c=start.checkpoint;
 return start.releaseConfirmed&&!start.requiresProof&&plan&&c?.planId===plan.planId&&
  c.contentHash===plan.contentHash&&c.reviewId===plan.review?.reviewId&&
  plan.review?.decision==='approved'&&c.reviewSequence===plan.review.sequence?c.snapshotId:null;
}
function PlanDetail({route,session,onDirty,start}){
 const p=session.view?.plan,c=session.view?.configuration,canRead=p?.subjectAccess?.canRead===true,binding=JSON.stringify([start.scope,p?.planId,p?.contentHash,canRead,session.revision]),blank=()=>({binding,subjects:null,labelError:'',reviewReason:'',releaseReason:'',confirm:null}),[stored,setStored]=useState(blank),live=useRef(null),panel=useRef(null),generation=useRef(0),source=session.view?.snapshot?.manifest??session.view?.preview?.manifest,preview=session.view?.preview;
 const released=confirmedSnapshot(start,p);
 const values=stored.binding===binding?stored:blank();if(stored.binding!==binding)setStored(values);
 const {subjects,labelError,reviewReason,releaseReason,confirm}=values,signature=JSON.stringify([start.scope,route.studyId,p?.planId,p?.contentHash,p?.review?.reviewId,p?.review?.sequence,p?.review?.decision,session.revision,preview?.manifestHash,session.view?.snapshot?.basis?.snapshotId]);live.current={binding,signature};
 function update(field,value){if(!start.isCurrentScope()||live.current.binding!==binding||live.current.signature!==signature)return;setStored(old=>({...((old.binding===binding)?old:blank()),[field]:value}));}
 const setSubjects=v=>update('subjects',v),setLabelError=v=>update('labelError',v),setReviewReason=v=>update('reviewReason',v),setReleaseReason=v=>update('releaseReason',v),setConfirm=v=>update('confirm',v);
 useEffect(()=>{const token=++generation.current;setSubjects(null);setLabelError('');if(!p||!canRead)return;const labels=createCaptureClient({onAccessLost:e=>{if(e.status===401)window.dispatchEvent(new CustomEvent('qiyan:auth-refresh'));}});void Promise.all(p.definition.subjectIds.map(async id=>{const value=await labels.request('/research-studies/'+route.studyId+'/subjects/'+id);if(value.subject?.id!==id)throw Error('受试者编号与计划范围不匹配。');return value.subject;})).then(values=>{if(token===generation.current)setSubjects(values);}).catch(e=>{if(token===generation.current&&!e.stale)setLabelError('受试者编号暂不可核对，请重新读取当前计划。');});return()=>{generation.current++;labels.invalidate();};},[binding]);
 useEffect(()=>{onDirty('planReasons',!!reviewReason||!!releaseReason);return()=>onDirty('planReasons',false);},[reviewReason,releaseReason,onDirty]);
 const completeStart=useCallback(()=>{setReleaseReason('');onDirty('planReasons',!!reviewReason);},[binding,signature,onDirty,reviewReason]);
 useEffect(()=>{if(session.view?.snapshot&&confirm?.kind==='release')setConfirm(null);},[session.view?.snapshot]);
 function confirmOld(choice){if(start.isLocked()||!start.isCurrentScope()||live.current.signature!==signature)return;setConfirm({...choice,signature,url:location.href,reason:choice.kind==='release'?releaseReason.trim():reviewReason.trim()});}
 if(!p&&!start.checkpoint&&!start.confirming&&!start.job&&!route.jobId)return null;
 const raw=p?.definition?.sourceKind==='raw_technical';
 const numbered=!canRead&&session.verified&&releasedSubjectLabels(p,session.view?.snapshot);
 const labels=canRead?subjects:numbered;
 const protocol=p?c.protocols.find(x=>x.id===p.definition.protocolVersionId):null,baseline=analysisBaseline(protocol?.visitPlans),subjectLabel=id=>labels?.find(s=>s.id===id)?.subjectId||'编号暂不可核对';
 return <div ref={panel} className="fa-plan"><>{p&&<><h3>{protocolLabel(protocol)} · 合成分析计划</h3><p>{approval[p.review?.decision]||'待审批'} · 受试者为统计单位 · {raw?'基线原件技术测量':p.definition.pairedVisitCode?`配对变化（${p.definition.pairedVisitCode} 复查减基线）`:'基线访视'} · 描述统计{baseline?.name&&` · 基线为「${baseline.name}」`}</p><p>{p.definition.reason}</p>{labelError&&<p className="ep-error" role="alert">{labelError}</p>}{canRead&&!labelError&&<p>所选受试者：{subjects?subjects.map(s=>s.subjectId).join('、'):'正在核对编号…'}</p>}<details className="fa-mapping" key={'mapping-'+(p.review?.decision??'pending')} open={p.review?.decision!=='approved'}><summary>查看{p.definition.variables.length}个分析字段与来源</summary><div className="fa-table-scroll"><table><thead><tr><th>{raw?'测量范围':'固定表单'}</th><th>{raw?'采集指标':'字段'}</th><th>类型</th><th>单位</th></tr></thead><tbody>{p.definition.variables.map(v=>{const l=label(c,v);return <tr key={v.key}><td>{l.form}</td><td>{l.field}</td><td>{types[v.valueType]}</td><td>{v.unit??'未声明'}</td></tr>;})}</tbody></table></div></details><details><summary>查看计划追溯</summary><p className="fc-preserve">计划摘要：{p.contentHash}</p><p>合成分析约定：{p.definition.sapVersion}；变量映射约定：{p.definition.variableMapVersion}。</p>{p.review&&<p>第{p.review.sequence}次审批：{approval[p.review.decision]}。{p.review.reason}</p>}</details>{p.capabilities.canReviewPlan&&<details className="fa-approval" key={p.review?.decision||'pending'} open={p.review?.decision!=='approved'}><summary>{p.review?.decision==='approved'?'管理计划审批':'计划审批'}</summary><label className="ep-label">审批理由<textarea aria-label="分析计划审批理由" disabled={session.blocked} value={reviewReason} maxLength={5000} onChange={e=>setReviewReason(e.target.value)}/></label><div className="ep-actions">{(!p.review||p.review.decision==='revoked')&&<Button primary={!p.review||p.review.decision==='revoked'} disabled={session.blocked||!reviewReason.trim()} onClick={()=>confirmOld({trigger:document.activeElement,kind:'review',decision:'approved',expectedSequence:p.review?.sequence??0})}>批准分析计划</Button>}{p.review?.decision==='approved'&&<Button disabled={session.blocked||!reviewReason.trim()} onClick={()=>confirmOld({trigger:document.activeElement,kind:'review',decision:'revoked',expectedSequence:p.review?.sequence??0})}>撤销计划批准</Button>}</div></details>}{p.review?.decision==='approved'&&<section><h3>{session.view.snapshot?'固定快照':'当前分析数据'}</h3>
   {session.view.snapshot&&canRead&&<Button disabled={session.blocked} onClick={()=>void session.preview()}>查看当前数据</Button>}
   {!source&&!session.view.sourceError&&!start.checkpoint&&!start.job&&!session.pending&&session.verified&&<p role="status">{analysisReleaseChoice(p)?.message??'正在读取数据并核对来源…'}</p>}
   {session.view.sourceError&&<Button primary disabled={session.blocked} onClick={()=>void session.preview()}>{session.busy?'正在重新核对…':'重新核对当前数据'}</Button>}{session.view.sourceError&&<p className="ep-error" role="alert">{session.view.sourceError} 已停止展示原数据，请处理后重新核对。</p>}{source&&<><p>{session.view.snapshot?'已读取固定快照，当前来源与使用条件已核对。':released?'本次已放行，请以固定快照为准。':'当前数据来源已核对。'} 本次{source.subjectCount}名受试者、{source.rowCount}条观察。</p>{labels?<div className="fa-table-scroll"><table aria-label="分析变量原值与来源"><thead><tr><th>{canRead?'受试者':'本计划序号'}</th><th>访视状态</th>{source.variables.map(v=><th key={v.key}>{pairedLabel(source.pairedVisitCode,v,label(c,v).field)}</th>)}</tr></thead><tbody>{source.rows.map(row=><tr key={row.visitId}><th>{subjectLabel(row.subjectId)}</th><td>{source.pairedVisitCode?'基线与复查均已完成':visitStatus[row.visitStatus]||'状态待核对'}</td>{source.variables.map(v=>{const cell=row.cells.find(x=>x.key===v.key);return <td key={v.key}><span className="fc-preserve">{source.pairedVisitCode&&v.key.endsWith('_change')&&cell.missing?'未成对':displayAnalysisCell(cell)}</span>{!canRead?(raw?<div>已放行测量值</div>:cell.source?.ref?.revisionNo&&<div>第{cell.source.ref.revisionNo}次修订</div>):raw?<RawSource cell={cell} modality={v.modality} studyId={route.studyId} visitId={row.visitId}/>:source.pairedVisitCode&&v.key.endsWith('_change')?null:<a href={captureUrl('s09',route.studyId,{visitId:source.pairedVisitCode&&v.key.endsWith('_followup')?row.followupVisit.visitId:row.visitId,assignmentId:cell.source.ref.assignmentId,responseId:cell.source.ref.responseId,revisionNo:String(cell.source.ref.revisionNo),contentHash:cell.source.ref.contentHash})}>查看第{cell.source.ref.revisionNo}修订来源</a>}</td>;})}</tr>)}</tbody></table></div>:<p>{canRead?'请先核对受试者编号，再查看逐人原值。':preview?'逐人原值仅在数据放行后显示。':'请重新核对放行数据。'}</p>}{preview&&<><p>数据质量：{released?'已放行':preview.evaluation.status==='blocked'?'存在阻断':preview.evaluation.status==='not_evaluable'?'尚不能评估':'可放行'}。阻断 {preview.evaluation.blockingCount} 项，告警 {preview.evaluation.warningCount} 项。</p>{canRead&&preview.evaluation.blockingCount>0&&<a href={captureUrl('s05',route.studyId)}>查看数据疑问</a>}{p.capabilities.canReleaseSnapshot&&raw&&<p>请逐人核对原件、指标值和采集条件。技术测量不用于临床判断。</p>}</>}{session.view.snapshot&&!start.active&&<a href={methodsUrl(route.studyId,{planId:p.planId,snapshotId:session.view.snapshot.basis.snapshotId})}>查看本次描述统计与计算记录</a>}<details><summary>查看数据来源追溯</summary><p className="fc-preserve">来源摘要：{preview?.manifestHash??session.view.snapshot.basis.manifestHash}</p>{session.view.snapshot&&<p>固定结构质量放行版本：{session.view.snapshot.basis.qualityGateVersion}。</p>}</details></>}</section>}</>}</>{(p?.review?.decision==='approved'||start.checkpoint||start.confirming||start.job||route.jobId)&&<AnalysisStartControl key={start.scope} start={start} session={session} branch="ordinary" studyId={route.studyId} releaseBlocked={raw&&!subjects} reason={raw&&!subjects?'':releaseReason} onComplete={completeStart}/>}{preview&&p?.review?.decision==='approved'&&p.capabilities.canReleaseSnapshot&&!start.job&&!released&&!start.active&&<details className="fa-separate"><summary>只放行，不启动分析</summary><label className="ep-label">放行理由<textarea aria-label="分析快照放行理由" value={releaseReason} maxLength={5000} disabled={session.blocked} onChange={e=>setReleaseReason(e.target.value)}/></label><Button disabled={session.blocked||start.active||raw&&!subjects||!releaseReason.trim()||!canReleaseAnalysis(p,preview)} onClick={()=>confirmOld({trigger:document.activeElement,kind:'release',manifestHash:preview.manifestHash})}>仅放行快照</Button></details>}<>{p&&<><section><h3>已保存快照</h3><p>历史记录会保留，打开时重新核对当前来源、审批及用途；已有快照不能代替当前授权。</p>{released&&!p.snapshots.some(s=>s.snapshotId===released)&&<p><a href={analysisUrl(route.studyId,{planId:p.planId,snapshotId:released})}>查看本次放行的固定快照</a></p>}{p.snapshots.length?<ul>{p.snapshots.map(s=><li key={s.snapshotId}><a href={analysisUrl(route.studyId,{planId:p.planId,snapshotId:s.snapshotId})}>查看{date(s.createdAt)}的固定快照</a></li>)}</ul>:released||session.view.snapshot?null:session.busy||start.busy||start.confirming||session.releaseSync?.validating?<p role="status">正在核对放行与分析进度…</p>:session.pending||start.checkpoint||start.job||!session.verified?<p>请以本次放行和分析的核对结果为准。</p>:session.view.preview?null:<p>本计划尚无放行快照。</p>}{p.nextSnapshotsCursor&&<Button disabled={session.blocked} onClick={()=>void session.more('snapshots')}>查看更多快照</Button>}</section>{confirm&&<ConfirmDialog title={confirm.kind==='release'?'放行此分析快照？':confirm.decision==='approved'?'批准此合成分析计划？':'撤销此分析计划的批准？'} confirmLabel={confirm.kind==='release'?'确认放行快照':confirm.decision==='approved'?'确认批准计划':'确认撤销批准'} danger={confirm.decision==='revoked'} returnFocus={confirm.trigger} fallbackFocus={panel.current} onCancel={()=>setConfirm(null)} onConfirm={()=>{const choice=confirm;if(!choice||start.isLocked()||!start.isCurrentScope()||choice.signature!==live.current.signature||choice.url!==location.href)return;setConfirm(null);void session.send(choice.kind,choice.kind==='release'?{previewHash:choice.manifestHash,reason:choice.reason}:{expectedSequence:choice.expectedSequence,decision:choice.decision,reason:choice.reason});}}><p>{confirm.kind==='release'&&raw?'请确认已核对每份原件及采集条件。放行将固定技术测量值和原件来源，不会自动运行统计。':confirm.kind==='release'?'将固定当前3名受试者、原值、修订来源及质量放行依据；不会自动运行统计。':confirm.decision==='approved'&&raw?'本次只审批基线指标与合成数据范围，放行前仍须逐人核对原件和测量值。':confirm.decision==='approved'?'将按当前范围记录批准事实；数据仍需提交、审阅、锁定并通过放行核对。':'将阻止此计划继续产生或使用分析快照；历史记录保留。'}</p></ConfirmDialog>}</>}</></div>;
}
function LegacyFormalAnalysisWorkspace(){
 let route,invalid;try{route=readAnalysisRoute(location.search);}catch(e){invalid=e.message;}
 const startLock=useRef(true),session=useFormalAnalysis(route,startLock),start=useAnalysisStart({branch:'ordinary',route,session,lock:startLock}),host=useRef(null),dirty=useRef({}),startGuard=useRef(false),allowLeave=useRef(false),[leave,setLeave]=useState(null),markDirty=useCallback((key,value)=>{dirty.current[key]=value;},[]);
 startGuard.current=start.dirty;
 useEffect(()=>{document.title='统计分析｜岐研';},[]);
 useEffect(()=>{dirty.current.analysisStart=start.dirty;},[start.busy,start.checkpoint,start.dirty]);
 useEffect(()=>{dirty.current={};},[session.actor,session.revision]);
 useEffect(()=>{const protect=()=>Object.values(dirty.current).some(Boolean)||!!session.pending||startGuard.current,unload=e=>{if(!allowLeave.current&&protect()){e.preventDefault();e.returnValue='';}},navigate=e=>{if(!protect()||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const link=e.target.closest?.('a[href],button[data-page],.qiyan-context-breadcrumb button,.qiyan-header-brand');if(!link||link.target==='_blank')return;let url=link.href;if(link.dataset.page)url='/pages/'+link.dataset.page+'/';else if(link.closest('.qiyan-context-breadcrumb'))url=link.textContent==='研究概览'&&route?'/pages/s01/?'+new URLSearchParams({researchStudy:'1',studyId:route.studyId}):'/pages/p01/';else if(link.matches('.qiyan-header-brand'))url='/pages/p002/';if(!url)return;const u=new URL(url,location.href);if(u.href===location.href||u.origin===location.origin&&u.pathname===location.pathname&&u.search===location.search)return;e.preventDefault();e.stopPropagation();setLeave({url:u.href,trigger:link});};window.addEventListener('beforeunload',unload);document.addEventListener('click',navigate,true);return()=>{window.removeEventListener('beforeunload',unload);document.removeEventListener('click',navigate,true);};},[session.pending,route?.studyId]);
 if(!route)return <main className="platform-main execution-preparation rh-formal-analysis"><div className="wf-content"><p role="alert">{invalid}</p><a href="/pages/p01/">返回我的工作台</a></div></main>;
 const view=session.view;
 const home='/pages/s01/?'+new URLSearchParams({researchStudy:'1',studyId:route.studyId});
 const title=view?.configuration?.study?.title;
 const isFixed=!!(route.snapshotId||route.jobId||route.runGroupId);
 const selectPlan=(event,planId)=>{
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||isFixed||
     startGuard.current||Object.values(dirty.current).some(Boolean)||session.pending||session.blocked)return;
  if(session.selectPlan(planId))event.preventDefault();
 };
 const directory=view?.plans&&<>
  <ul className="fa-plan-list">{view.plans.items.map(p=><li key={p.planId}><strong>{protocolLabel(view.configuration.protocols.find(v=>v.id===p.definition.protocolVersionId))} · 合成分析计划</strong><p>{approval[p.decision]||'待审批'} · {p.definition.subjectIds.length}名受试者 · {p.definition.sourceKind==='raw_technical'?'基线原件 · '+rawLabel(p.definition.variables[0]):p.definition.pairedVisitCode?'配对变化（'+p.definition.pairedVisitCode+' 复查减基线）':'基线'}{p.definition.sourceKind!=='raw_technical'&&' · '+p.definition.variables.length+'个字段'}</p><p>{p.definition.reason}</p> {p.planId===view.plan?.planId?<span aria-current="true">当前计划</span>:<a href={analysisUrl(route.studyId,{planId:p.planId})} onClick={e=>selectPlan(e,p.planId)}>查看分析计划</a>}</li>)}</ul>{!view.plans.items.length&&<p>当前研究暂无分析计划。</p>}{view.plans.nextCursor&&<Button disabled={session.blocked} onClick={()=>void session.more('plans')}>查看更多分析计划</Button>}
{route.rawSubjectId&&!view.plans.capabilities.canSubmitPlan&&<p role="status">基线原件技术测量计划须由租户管理员提交。请联系管理员核对原件归属与分析用途。</p>}{view.plans.capabilities.canSubmitPlan&&<NewPlan key={session.actor+':'+session.revision} route={route} session={session} onDirty={markDirty}/>}
 </>;
 return <main ref={host} className="platform-main execution-preparation rh-formal-capture rh-formal-analysis" aria-busy={session.busy||start.busy}><div className="wf-content ep-content">
 <header className="fa-heading"><nav className="fa-breadcrumb" aria-label="面包屑">
  <a href="/pages/p01/">我的工作台</a><span aria-hidden="true">/</span>
  <a href={home}>研究概览</a><span aria-hidden="true">/</span>
  <span aria-current="page">统计分析</span>
 </nav>
 {title&&session.verified&&<h1 className="fa-study">{title}</h1>}</header>
 {session.verified&&<SubjectNavigation studyId={route.studyId} active="analysis" title="" capabilities={(view?.plan??view?.plans)?.subjectAccess??{canRead:false}} identity={session.actor+':'+session.authVersion}/>}
 {session.error&&<p className="ep-error" role="alert">{session.error}</p>}{start.error&&!view?.preview&&!start.checkpoint&&<p role="alert">{start.error}</p>}{session.notice&&<p role="status">{session.notice}</p>}{(!session.verified||session.pending)&&<div className="ep-actions">{!session.verified&&<Button disabled={session.busy} onClick={()=>void session.load()}>重新核对当前计划</Button>}{session.pending&&<Button disabled={!session.verified||session.busy} onClick={()=>void session.recover()}>核对上次操作结果</Button>}</div>}<div className="main-grid"><Card title="统计分析">
 {view?.plan&&!isFixed&&<details className="fa-switch" key={view.plan.planId} onToggle={e=>{if(e.currentTarget.open&&!view.plans)void session.openDirectory();}}>
  <summary>切换或新建分析计划</summary>
  {directory??(session.busy?<p role="status">正在读取分析计划…</p>:<Button disabled={session.blocked} onClick={()=>void session.openDirectory()}>读取计划列表</Button>)}
 </details>}
 {!view?.plan&&directory}
  {view&&session.actor&&!route.rawSubjectId&&<FeaturePairs key={route.studyId+':'+session.actor} studyId={route.studyId} accountId={session.actor} enabled={session.verified&&!session.pending} onDirty={markDirty}/>} {!view&&session.error&&<p>可返回研究概览核对当前研究和授权。</p>}{!view&&!session.error&&<p role="status">正在读取分析计划…</p>}<PlanDetail key={start.scope} route={route} session={session} onDirty={markDirty} start={start}/></Card><div className="stack"><Card title="常用操作"><div className="ep-actions"><a className="study-data-link" href={studyDataHref(route.studyId)}>回看研究数据</a>{isFixed&&<a href={analysisUrl(route.studyId)}>返回分析计划</a>}<a href={captureUrl('s09',route.studyId)}>查看访视与采集记录</a><a href={captureUrl('s05',route.studyId)}>查看数据疑问</a></div>{view&&!confirmedSnapshot(start,view.plan)&&<p>{view?.plan?.review?.decision==='approved'?view.sourceError?'数据核对未完成，请查看当前数据提示。':view.preview?.evaluation.status==='blocked'?'请先处理下方数据阻断。':view.preview?'请核对原值及质量结果。':view.snapshot?'当前显示已保存的固定快照。':'':view?.plan?'下一步：由有权人员核对范围与用途，审批分析计划。':view.plans?.capabilities?.canSubmitPlan?'请核对授权范围、适用访视和统计用途。':'可回看已获授权的分析计划。'}</p>}</Card></div></div>{leave&&<ConfirmDialog title={session.pending?'上次操作仍待核对':'离开前保留修改'} confirmLabel="离开此页" returnFocus={leave.trigger} fallbackFocus={host.current} onCancel={()=>setLeave(null)} onConfirm={()=>{dirty.current={};allowLeave.current=true;location.assign(leave.url);}}><p>{session.pending?'核对标记会保留，返回后请先核对原操作结果。':'未提交的选择与理由只在此页保留，离开将丢失。'}</p></ConfirmDialog>}</div></main>;
}

export default function FormalAnalysisWorkspace(){useEffect(()=>{document.title='统计分析｜岐研';},[]);let route;try{route=readAnalysisRoute(location.search);}catch{}return <FullStudyModeGate route={route} legacy={LegacyFormalAnalysisWorkspace} full={FullStudyAnalysisWorkspace}/>;}
