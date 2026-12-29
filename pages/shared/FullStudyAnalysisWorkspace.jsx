import {SubjectNavigation} from './SubjectNavigation.jsx';
import {analysisUrl} from '../../src/formal-analysis-session.js';
import {studyDataHref} from '../../src/study-data-navigation.js';
import './subject-data.css';
import {fullAnalysisJobURL} from '../../src/analysis-job-session.js';
import React,{useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import useFullStudyAnalysis from './useFullStudyAnalysis.js';
import AnalysisStartControl from './AnalysisStartControl.jsx';
import useAnalysisStart from './useAnalysisStart.js';
import {archivedDeliveries,fullStudyDefinition,canStartFullStudyGroup,canPreviewFullStudySources,fullStudyDispatchedCount} from '../../src/full-study-ui-session.js';
import {reportsUrl} from '../../src/formal-reports-session.js';
import './full-study-v2.css';
import FullStudySourceRecovery from './FullStudySourceRecovery.jsx';
import FullStudyReviewProgress from './FullStudyReviewProgress.jsx';
import {FullStudySlices,fullStudyStatus as status} from './FullStudySlices.jsx';
export default function FullStudyAnalysisWorkspace({route,configuration,identity}){
 const startLock=useRef(true),session=useFullStudyAnalysis(route,configuration,startLock),start=useAnalysisStart({branch:'full',route,session,lock:startLock}),{view,blocked}=session,busy=session.busy||start.busy,[reason,setReason]=useState(''),[issue,setIssue]=useState(''),[confirm,setConfirm]=useState(null),[leave,setLeave]=useState(null),allowLeave=useRef(false);
 const [standaloneReason,setStandaloneReason]=useState('');
 useEffect(()=>setStandaloneReason(''),[start.scope,view?.preview?.manifestHash]);
 const plan=view?.plan,group=view?.group,caps=configuration.capabilities??{},jobProgressURL=group?.jobId?fullAnalysisJobURL(group,route.studyId):null,dirty=!!standaloneReason||!!reason||!!session.pending||start.dirty;
 useEffect(()=>{const unload=e=>{if(!allowLeave.current&&dirty){e.preventDefault();e.returnValue='';}},click=e=>{const link=e.target.closest?.('a[href],button[data-page],.qiyan-context-breadcrumb button,.qiyan-header-brand');if(!link||!dirty||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||link.target==='_blank')return;e.preventDefault();e.stopPropagation();let url=link.href;if(link.dataset.page)url='/pages/'+link.dataset.page+'/';else if(link.closest('.qiyan-context-breadcrumb'))url=link.textContent==='研究概览'?'/pages/s01/?'+new URLSearchParams({researchStudy:'1',studyId:route.studyId}):'/pages/p01/';else if(link.matches('.qiyan-header-brand'))url='/pages/p002/';if(url)setLeave({url,trigger:link});};window.addEventListener('beforeunload',unload);document.addEventListener('click',click,true);return()=>{window.removeEventListener('beforeunload',unload);document.removeEventListener('click',click,true);};},[dirty,busy]);
 useEffect(()=>{if(view?.snapshot&&confirm?.path?.endsWith('/snapshots'))setConfirm(null);},[view?.snapshot]);
 function selectAnalysis(fn){if(start.checkpoint?.stage==='completed'&&!start.core.endCompleted())return;fn();}
 function command(path,body,options){if(startLock.current)return;setConfirm({path,body,options,trigger:document.activeElement});}
 function submit(){try{const definition=fullStudyDefinition(configuration,{sapVersion:configuration.caseMetadata?.sapVersion||'full-study-sap-v2',variableMapVersion:configuration.caseMetadata?.variableMapVersion||'full-study-map-v2',reason});command('/plans',{definition});}catch(e){setIssue(e.message);}}
 const navigation=identity&&<SubjectNavigation studyId={route.studyId} active="analysis" capabilities={configuration.subjectAccess??{canRead:false}} identity={identity}/>;
 const manifest=view?.snapshot?.manifest??view?.preview?.manifest,slices=group?.slices??manifest?.slices??[];
 if(configuration.archiveOnly){
  const verified=session.verified&&!session.error&&!view?.sourceError&&!busy;
  const confirmed=verified&&group?.status==='completed'&&group.reviewStatus==='confirmed';
  const delivery=confirmed&&archivedDeliveries(view?.runs,route.studyId).find(row=>row.runGroupId===group.id);
  const others=verified?view?.runs?.items?.filter(g=>g.id!==group?.id):[];
  return <main className="platform-main execution-preparation rh-formal-analysis full-study-v2" aria-busy={busy}><div className="wf-content ep-content">{navigation}
   <p className="notice">合成数据模拟 · 四个逻辑访视，仅供核对流程，不能据此推断临床效果。</p>
   <Card title="整课题分析结果">
    {session.error&&<p role="alert">{session.error}</p>}
    {view?.sourceError&&<p role="alert">所选结果的依据已变化，请核对其他运行或报告。</p>}
    {busy&&<p role="status">正在核对分析与报告来源…</p>}
    {verified&&group&&<p role="status">{status[group.status]||'状态待核对'} · {view?.plan?.definition?.reason}</p>}
    <div className="ep-actions">
     {delivery&&<a href={reportsUrl(route.studyId,{artifactId:delivery.artifactId})}>查看固定报告</a>}
     <a href={reportsUrl(route.studyId)}>本研究报告</a>
     <a href={studyDataHref(route.studyId)}>回看研究数据</a>
     <Button disabled={busy} onClick={()=>void session.load()}>重新核对当前来源</Button>
    </div>
    {!!others?.length&&<details><summary>其他分析运行</summary><ul>{others.map(g=><li key={g.id}><a href={analysisUrl(route.studyId,{runGroupId:g.id})}>{new Date(g.createdAt).toLocaleString('zh-CN')}</a></li>)}</ul></details>}
    {confirmed?<FullStudySlices slices={slices} shortcuts/>:!session.error&&!busy&&!view?.sourceError&&<p>当前运行没有可交付的已确认结果。</p>}
   </Card>
  </div></main>;
 }
 return <main className="platform-main execution-preparation rh-formal-analysis full-study-v2" aria-busy={busy}><div className="wf-content ep-content">{navigation}<p className="notice">合成数据整课题模拟 · 四个逻辑访视，不代表真实完成八周随访或临床统计结论。</p>{(session.error||issue)&&<p role="alert">{session.error||issue}</p>}{session.notice&&<p role="status">{session.notice}</p>}{start.error&&!view?.preview&&!start.checkpoint&&<p role="alert">{start.error}</p>}<div className="ep-actions"><a className="study-data-link" href={studyDataHref(route.studyId)}>回看研究数据</a><a className="full-study-return" href={'/pages/s01/?'+new URLSearchParams({researchStudy:'1',studyId:route.studyId})}>返回研究概览</a><Button disabled={busy} onClick={()=>void session.load()}>重新核对当前来源</Button>{session.pending&&session.pending.action!=='reviewOperation'&&<Button disabled={busy||!session.verified} onClick={()=>void session.recover()}>核对上次操作结果</Button>}{session.retryable&&['create','process','review','reviewStep'].includes(session.pending?.action)&&!(session.pending?.action==='reviewStep'&&session.reviewOperation?.canContinue)&&<Button disabled={startLock.current||busy||!session.verified||session.pending.action==='review'&&!reason.trim()||session.pending.action==='reviewStep'&&session.reviewOperation?.status!=='completed'&&!session.reviewOperation?.canContinue} onClick={()=>void session.retryPending({conclusion:'confirmed',comment:reason})}>{session.pending.action==='reviewStep'&&session.reviewOperation?.status==='completed'?'归档未证明步骤':'以原请求继续'}</Button>}</div>
 <Card title="整课题分析计划"><ul>{view?.plans?.items?.map(p=><li key={p.planId}><Button disabled={blocked} onClick={()=>selectAnalysis(()=>session.selectPlan(p.planId))}>{p.definition?.reason||'查看分析计划'} · {p.decision==='approved'?'已批准':'待核对'}</Button></li>)}</ul>{caps.canSubmitPlan&&<details key={plan?.planId} open={!plan}><summary>提交模拟统计计划</summary><fieldset disabled={blocked}><label>计划与审核理由<textarea aria-label="计划与审核理由" value={reason} maxLength={5000} onChange={e=>setReason(e.target.value)}/></label><Button disabled={blocked||!reason.trim()} onClick={submit}>提交分析计划</Button></fieldset></details>}
 {plan&&<><h3>当前计划</h3><p>{plan.definition?.reason} · {plan.review?.decision==='approved'?'已批准':'待审批'}</p>{caps.canReviewPlan&&<details key={plan.review?.decision} open={plan.review?.decision!=='approved'}><summary>计划审批</summary><div className="ep-actions"><label>审核理由<textarea aria-label="审核理由" disabled={blocked} value={reason} maxLength={5000} onChange={e=>setReason(e.target.value)}/></label><Button disabled={blocked||!reason.trim()} onClick={()=>command('/plans/'+plan.planId+'/reviews',{expectedSequence:plan.review?.sequence??0,decision:'approved',reason})}>批准分析计划</Button>{plan.review?.decision==='approved'&&<Button disabled={blocked||!reason.trim()} onClick={()=>command('/plans/'+plan.planId+'/reviews',{expectedSequence:plan.review.sequence,decision:'revoked',reason})}>撤销计划批准</Button>}</div></details>}
 <FullStudySourceRecovery sourceError={view?.sourceError} pending={!!session.pending} disabled={startLock.current||!canPreviewFullStudySources({verified:session.verified,busy,approved:plan.review?.decision==='approved',pending:session.pending,sourceError:view?.sourceError})} onPreview={()=>selectAnalysis(()=>void session.preview())}/>{view?.preview&&<><p>质量核验：{view.preview.evaluation?.blockingCount??'尚未核对'}项阻断</p></>}
 </>}{(plan||start.checkpoint||start.confirming||start.job||route.jobId)&&<AnalysisStartControl key={start.scope} start={start} session={session} branch="full" studyId={route.studyId} reason={standaloneReason} onComplete={()=>setStandaloneReason('')}/>}{view?.preview&&caps.canReleaseSnapshot&&!start.job&&!start.active&&<details className="fa-separate"><summary>只放行，不启动分析</summary><label className="ep-label">放行理由<textarea aria-label="分析快照放行理由" value={standaloneReason} disabled={blocked} maxLength={5000} onChange={e=>setStandaloneReason(e.target.value)}/></label><Button disabled={blocked||start.active||view.preview.evaluation?.status!=='review_required'||view.preview.evaluation?.blockingCount!==0||!standaloneReason.trim()} onClick={()=>command('/plans/'+plan.planId+'/snapshots',{previewHash:view.preview.manifestHash,reason:standaloneReason})}>仅放行快照</Button></details>}{plan&&<><ul>{plan.snapshots?.map(s=><li key={s.snapshotId}><Button disabled={blocked} onClick={()=>selectAnalysis(()=>session.selectSnapshot(s.snapshotId))}>选择已冻结快照 · {new Date(s.createdAt).toLocaleString('zh-CN')}</Button></li>)}</ul>{view?.snapshotId&&!view?.sourceError&&<p>已选定当前计划的固定快照。</p>}</>}
 </Card><Card title="整课题分组计算"><p>按组、时点和字段逐组调用实际统计算子。缺失与结构性不适用分别保留；各字段使用自己的有效分母。</p><ul>{view?.runs?.items?.map(g=><li key={g.id}><Button disabled={blocked} onClick={()=>selectAnalysis(()=>void session.selectGroup(g.id))}>查看既有整课题运行 · {g.createdAt?new Date(g.createdAt).toLocaleString('zh-CN'):'已登记'}</Button></li>)}</ul>{group&&<><p role="status">{status[group.status]||'状态待核对'} · 尚待派发 {group.remaining} 组{jobProgressURL&&<> · <a href={jobProgressURL}>查看后台分析进度</a></>}</p><progress aria-label="实际已派发计算组" max={Math.max(1,group.slices.filter(s=>s.snapshotId).length)} value={fullStudyDispatchedCount(group)}/>{group.remaining>0&&<Button primary disabled={blocked||group.capabilities.canProcessRun!==true||['blocked','cancelled'].includes(group.status)} onClick={()=>command('/runs/'+group.id+'/process',{expectedStateHash:group.stateHash,limit:1},{process:true})}>继续逐组计算</Button>}{group.capabilities.canReview&&!session.reviewOperation&&<Button primary disabled={blocked||!reason.trim()} onClick={()=>command('/runs/'+group.id+'/reviews',{conclusion:'confirmed',comment:reason})}>确认全部实际计算结果</Button>}{group.capabilities.canCancel&&<Button disabled={blocked} onClick={()=>command('/runs/'+group.id+'/cancel',{})}>取消本次运行</Button>}{group.status==='completed'&&group.reviewStatus==='confirmed'&&<a href={reportsUrl(route.studyId,{runGroupId:group.id})}>查看报告预览 →</a>}</>}
 <FullStudyReviewProgress operation={session.reviewOperation} busy={busy} onCheck={()=>void session.recover()} onContinue={()=>void session.continueReview()}/><FullStudySlices slices={slices}/></Card>
 {confirm&&<ConfirmDialog title="确认当前操作" confirmLabel="确认执行" returnFocus={confirm.trigger} onCancel={()=>setConfirm(null)} onConfirm={()=>{const c=confirm;setConfirm(null);void session.action(c.path,c.body,c.options);}}><p>将依据当前已核验的研究、计划和来源执行此操作，保留审计与版本；来源或权限变化时会停止。</p></ConfirmDialog>}{leave&&<ConfirmDialog title="离开前保留修改" confirmLabel="离开此页" returnFocus={leave.trigger} onCancel={()=>setLeave(null)} onConfirm={()=>{allowLeave.current=true;setReason('');location.assign(leave.url);}}><p>未提交的理由会丢失，结果未确认的请求将保留供返回后核对。</p></ConfirmDialog>}
 </div></main>;
}
