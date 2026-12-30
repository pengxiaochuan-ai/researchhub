import {isTranslationPolicy} from '../../src/article-translation-policy.js';
import{articleDeliveryStatus,articleReadingText,articleSourceCells,articleSourceGrid}from'../../src/article-delivery.js';
import './article-evidence-grid.css';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {createKnowledgeClient} from '../../src/knowledge-session.js';
import {createArticleAiSession,articleAiHref,articleEvidenceHref,hubAiHref} from '../../src/article-ai-session.js';
import Markdown from '../../src/knowledge-reuse/components/Markdown';
import AgentQuestion from './AgentQuestion.jsx';
import AgentHistory from './AgentHistory.jsx';
import AgentMessages,{useLatestAgentMessage} from './AgentMessages.jsx';
import AgentCommandComposer from './AgentCommandComposer.jsx';
import AgentPendingMessage from './AgentPendingMessage.jsx';
export {fitAgentQuestion as fitArticleQuestion} from './AgentQuestion.jsx';

const phaseLabel={checking:'正在核对原任务',idle:'尚未发送',ensuring:'正在准备本篇会话',sending:'正在确认提交',uncertain:'提交结果待核对',running:'正在执行',completed:'本次解读已完成',failed:'本次未交付解读'};
const fields={abstract:'摘要',body:'正文',table:'表格文字'};
const omitted={ 'image-pixels':'图片像素未参与解读','supplement-content':'补充材料内容未参与解读','unselected-text':'未选取的原文未参与解读' };
export function articleCitedFragmentIds(message){
  const p=message?.meta?.provenance;
  if(message?.meta?.sourceStatus!=='current'||!Array.isArray(p?.articleEvidence?.fragments))return [];
  const ids=new Set();
  if(isTranslationPolicy(p.articleResponseValidation?.schema)){
    for(const anchor of p.articleResponseValidation.anchors??[])ids.add(anchor.fragmentId);
  }
  for(const section of Object.values(p.articleResponseValidation?.response??{}))
    if(Array.isArray(section?.fragmentIds))for(const id of section.fragmentIds)ids.add(id);
  const comparisons=[p.articleResponseValidation?.sourceComparison,...Object.values(p.articleResponseValidation?.response??{}).map(s=>s?.sourceComparison)];
  for(const comparison of comparisons)for(const pair of Array.isArray(comparison?.pairs)?comparison.pairs:[])
    for(const side of [pair?.abstract,pair?.body])if(side?.fragmentId)ids.add(side.fragmentId);
  for(const fact of Array.isArray(p.articleNumericEvidence)?p.articleNumericEvidence:[])if(fact?.fragmentId)ids.add(fact.fragmentId);
  const review=p.articleResponseValidation?.sourceReview?.items;
  for(const item of Array.isArray(review)?review:[])
    for(const source of Array.isArray(item?.sources)?item.sources:[])if(source?.fragmentId)ids.add(source.fragmentId);
  return p.articleEvidence.fragments.filter(f=>ids.has(f.id)).map(f=>f.id);
}
export function revealArticleEvidence(root,fragmentIds=[]){
  const details=root?.querySelector('details');if(!details)return;
  details.open=true;
  const fragments=Array.from(root.querySelectorAll('[data-evidence-fragment]'));
  const target=fragments.find(f=>fragmentIds.includes(f.getAttribute('data-evidence-fragment')))??fragments[0]??details.querySelector?.('summary')??details;
  target.focus?.({preventScroll:true});
  const view=root.ownerDocument.defaultView;
  let container=target.parentElement;
  while(container&&!(/auto|scroll/.test(view.getComputedStyle(container).overflowY)&&container.scrollHeight>container.clientHeight))container=container.parentElement;
  if(container)container.scrollTop+=target.getBoundingClientRect().top-container.getBoundingClientRect().top-8;
  else target.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'auto'});
}
function SourceFragment({fragment}){
  const rows=articleSourceGrid(fragment);
  if(rows)return <div className="article-evidence-grid" tabIndex={0} role="region" aria-label="原文表格，可横向滚动">
    <table aria-label="原文表格选段"><tbody>{rows.map((row,index)=><tr key={index}>
      {row.map((value,column)=><td key={column}>{value}</td>)}
    </tr>)}</tbody></table>
  </div>;
  const cells=articleSourceCells(fragment);
  if(!cells)return <>{fragment.field==='table'&&<p>此处仅显示原始片段，请对照原文核对行列。</p>}<p className="article-reading">{fragment.text}</p></>;
  return <dl className="article-reading">{cells.map(({heading,value},index)=><React.Fragment key={index}>
    <dt>{heading}</dt><dd>{value||'（原格为空）'}</dd>
  </React.Fragment>)}</dl>;
}
function ArticleContext({article,revealRequest}){
  const root=useRef(null),active=revealRequest&&revealRequest.packHash===article.evidence.packHash;
  const referenced=new Set(active?revealRequest.fragmentIds:[]);
  useEffect(()=>{if(active)revealArticleEvidence(root.current,revealRequest.fragmentIds);},[revealRequest,article.evidence.packHash]);
  return <section ref={root} className="contextCard article-context" aria-label="固定文章与证据">
    <b>本次固定文章</b>{!article?<p>文章版本与授权核验后显示。</p>:<>
      <h3>{article.title}</h3><p>版本 {article.binding.articleVersion}<br/>审核 {article.binding.reviewVersion}</p>
      <a href={articleEvidenceHref(article.binding)}>返回这篇原文</a>
      <p>{article.coverage.notice}</p>
      <p>选取 {article.evidence.fragments.length} 段，共 {article.coverage.characters??article.evidence.fragments.reduce((n,f)=>n+f.length,0)} 字符；不是全文审阅。</p>
      {article.coverage.sections&&<p>方法／结果／讨论：{['methods','results','discussion'].map(k=>article.coverage.sections[k]?'已定位选段':'未选取或未定位').join('／')}；未定位不等于原文不存在。</p>}
      <details><summary>核对原文与选段</summary><dl><dt>原文 SHA-256</dt><dd>{article.binding.rawSha256}</dd></dl>
        {article.evidence.fragments.map(f=><section className="article-fragment" key={f.id} data-evidence-fragment={f.id} data-referenced={referenced.has(f.id)?'true':undefined} tabIndex={-1} aria-label={`${fields[f.field]??'原文'}引用依据 ${f.id}`}>
          <b>{fields[f.field]} · {f.id}</b><p>{f.locator?.kind==='jats'?'原文章节／段落定位：'+(f.locator.section||'未命名章节'):'原文字段定位'} · 偏移 {f.offset}，长度 {f.length}（字符）</p>
          {f.locator?.kind==='table-footnote'&&<p>{f.locator.label} · 表格脚注</p>}
          {f.locator?.kind==='table'&&<p>{[f.locator.label,f.locator.caption||f.locator.tableId].filter(Boolean).join(' · ')} · 第 {f.locator.rowIndex+1} 行（含列头）</p>}
          {f.locator?.kind==='table'&&!articleSourceCells(f)&&f.locator.columns?.length===1&&Array.isArray(f.locator.columns[0])&&f.locator.columns[0].every(x=>typeof x==='string')&&<p>列名：{f.locator.columns[0].join(' · ')}</p>}
          <SourceFragment fragment={f}/><a href={articleEvidenceHref(article.binding,f)}>核对这段原文</a>
        </section>)}
      </details>
      {!!article.omissions?.length&&<p>{article.omissions.map(x=>omitted[x]??'另有未选取组件').join('；')}。</p>}
    </>}
  </section>;
}
export function ArticleWorkspace({view,actions={},contextRail,renderContext,user,client,hubHref="/pages/ai01/",projectName}){
  const [selectedEvidence,setSelectedEvidence]=useState(null);
  const [pendingCommand,setPendingCommand]=useState(null);
  const threadRef=useLatestAgentMessage(view.messages,view.paused);
  const busy=['checking','ensuring','sending','running'].includes(view.phase),unavailable=view.kind!=='ready'||view.paused;
  const article=!unavailable&&view.article?.status!=='restricted'?view.article:null;
  const selected=(view.messages??[]).find(m=>m.id===selectedEvidence?.messageId)??view.answer;
  const sealed=selected?.meta?.sourceStatus==='current'?selected.meta.provenance?.articleEvidence:null;
  const context=article?<ArticleContext article={sealed?{...article,evidence:sealed,coverage:sealed.coverage,omissions:sealed.omissions}:article} revealRequest={sealed&&selected?.id===selectedEvidence?.messageId?selectedEvidence:null}/>:null;
  const rail=context?(renderContext?renderContext(context):<aside className="contextRail" aria-label="本次参考资料">{context}{contextRail}</aside>):null;
  const allowed=!unavailable&&article?.execution.canStart&&!view.quota?.blocked;
  return <div className={'workspace article-workspace'+(rail?' workspace-with-context':'')}>
    <section className="conversationList" aria-label="会话列表">
      <a className="newChat" href={hubHref}>＋ Hub 问答</a>
      {client&&<AgentHistory client={client} paused={view.paused} selectedId={view.sessionId} refreshKey={view.task?.id}/>}
      <p>{user?.displayName} · 本人会话</p><a href="/pages/e01/">返回研究论文</a>
    </section>
    <section className="chat" aria-label="单篇文章解读">{projectName&&<p className="ai-project-context">当前研究：{projectName}</p>}<div className="thread" ref={threadRef}>
      <h2>单篇文章 AI 解读</h2>
      {view.kind==='loading'&&<p role="status">正在核对固定文章、当前授权与本篇会话…</p>}
      {article&&<><p><b>{article.title}</b></p><p>{article.coverage.notice}。可先在右侧核对证据，再编辑问题。</p></>}
      {view.paused&&<p role="status">正在重新核验身份，暂停展示原文与提交。</p>}
      {!unavailable&&view.phase!=='idle'&&<p role="status">{(view.phase==='completed'&&articleDeliveryStatus(view.messages?.find(m=>m.id===view.task?.assistantMessageId)??view.answer)==='partial'?'本次解读部分完成':phaseLabel[view.phase])??'正在核对状态'}</p>}
      {article&&!article.execution.canStart&&<p role="status">{article.execution.message}</p>}
      {view.error&&<p role="alert">{view.error}</p>}
      {view.nextCursor&&<Button onClick={actions.loadOlder} disabled={unavailable||view.loadingOlder}>加载更早消息</Button>}
      {!view.paused&&view.messages?.length?<AgentMessages messages={view.messages} jobs={view.jobs} onEvidence={m=>{
        if(m.meta?.sourceStatus!=='current'||!m.meta.provenance?.articleEvidence)return;
        setSelectedEvidence({messageId:m.id,packHash:m.meta.provenance.articleEvidence.packHash,fragmentIds:articleCitedFragmentIds(m)});
      }}/>:view.answer&&<article className="hub-agent-answer article-reading" aria-label="本次解读"><Markdown allowImages={false} headingOffset={2}>{articleReadingText(view.answer)}</Markdown><p><a href={articleEvidenceHref(article.binding)}>［1］核对本篇来源</a></p></article>}
      {!unavailable&&article&&<AgentPendingMessage command={pendingCommand} messages={view.messages}/>}
      {view.task&&<p>{(view.phase==='completed'&&articleDeliveryStatus(view.messages?.find(m=>m.id===view.task?.assistantMessageId)??view.answer)==='partial'?'本次解读部分完成':phaseLabel[view.phase])}</p>}
      {view.error&&(view.phase!=='uncertain'||!allowed)&&<Button onClick={actions.refresh} disabled={view.paused||view.kind==='loading'||view.refreshing} loading={view.refreshing}>重新获取状态</Button>}
      {view.phase==='uncertain'&&allowed&&<Button onClick={actions.retryOriginal}>用原编号与原问题重试</Button>}
      {['restricted','error'].includes(view.kind)&&<p><a href="/pages/e01/">返回论文列表重新核对</a></p>}
    </div><div className="composer"><AgentCommandComposer client={client} sessionId={view.sessionId} paused={view.paused} unavailable={view.kind!=='ready'||!article?.execution?.canStart||article.status==='restricted'} running={busy} label="本篇研究问题" inputId="article-ai-question" initialQuestion={view.question??''} onRefresh={actions.refreshLatest} getSession={actions.ensureForQueue} onPendingChange={setPendingCommand} quota={view.quota}/></div></section>{rail}
  </div>;
}
export default function ArticleAgentPanel({user,scope,route,recordId,recovery,paused,renderContext}){
  const hubHref=route?.articleSessionId?hubAiHref(null,null,scope):'/pages/ai01/';
  const projectName=user?.studyGroups?.find(g=>g.id===scope?.studyGroupId)?.researchProjects.find(p=>p.id===scope.researchProjectId)?.name;
  useEffect(()=>{const create=e=>{if(!paused&&e.detail?.pageId==='ai01'&&e.detail?.label==='＋ 新建对话')location.assign(hubHref);};window.addEventListener('qiyan:page-action',create);return()=>window.removeEventListener('qiyan:page-action',create);},[paused,hubHref]);
  const client=useMemo(()=>createKnowledgeClient({scope:()=>scope}),[scope?.studyGroupId,scope?.researchProjectId]);
  const [view,setView]=useState({kind:'loading',phase:'idle',question:''}),machine=useRef(null);
  useEffect(()=>{
    const current=createArticleAiSession({recordId,articleSessionId:route?.articleSessionId,client,recovery,onChange:setView,onRecovery:value=>history.replaceState(null,'',articleAiHref(recordId,value,route))});
    machine.current=current;if(!paused)current.open();else current.pause();
    return()=>{current.dispose();if(machine.current===current)machine.current=null;};
  },[recordId,client]);
  useEffect(()=>{if(paused)machine.current?.pause();else if(machine.current?.getState().paused)machine.current.open();},[paused]);
  const actions=Object.fromEntries(['refresh','refreshLatest','ensureForQueue','loadOlder','send','retryOriginal','setQuestion'].map(name=>[name,(...args)=>machine.current?.[name](...args)]));
  return <ArticleWorkspace hubHref={hubHref} projectName={projectName} view={paused?{...view,paused:true,article:null,answer:null,messages:[]}:view} actions={actions} user={user} renderContext={renderContext} client={client}/>;
}
