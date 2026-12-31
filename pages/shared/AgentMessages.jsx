import {trialAnswer} from './trial-readout.js';
import {guideLinks} from './help-content.js';
import ReviewPapers from './ReviewPapers.jsx';
import {AgentProgress} from './AgentProgress.jsx';
import {AgentPaired} from './AgentPaired.jsx';
import {StudyConditions} from './StudyConditions.jsx';
import {visibleAnswer} from '../../src/agent-study-conditions.js';
import {ReviewOffer,ResearchReview} from './ResearchReview.jsx';
import {agentFailureMessage} from '../../src/agent-failure-message.js';
import {researchDesignLinks} from '../../src/research-design-links.js';
import{articleDeliveryStatus,articleReadout,articleGaps}from'../../src/article-delivery.js';
import React,{useEffect,useRef} from 'react';
import Markdown from '../../src/knowledge-reuse/components/Markdown';
import LiteratureSources from './LiteratureSources.jsx';
import PrivateMaterialSources from './PrivateMaterialSources.jsx';
import ResearchDataSources from './ResearchDataSources.jsx';
import {VideoChatAnswer} from './VideoSources.jsx';
export function useLatestAgentMessage(messages=[],paused=false){
 const ref=useRef(null),lastId=messages.at(-1)?.id;
 useEffect(()=>{
  const thread=ref.current,nodes=thread?.querySelectorAll('.agent-message'),last=nodes?.[nodes.length-1];if(paused||!thread||!last)return;
  if(last.classList.contains('hub-agent-answer')&&last.previousElementSibling?.querySelector('.review-papers[open] details[open]'))return;
  thread.scrollTop+=last.getBoundingClientRect().top-thread.getBoundingClientRect().top;
 },[lastId,paused]);
 return ref;
}
function completionLabel(job,messages){
 const answer=messages.find(m=>m.id===job.assistantMessageId);if(answer?.meta?.platformGuide){
  if(answer.meta.guideRoute==='model')return '已用 AI 匹配平台指引。';
  if(answer.meta.guideRoute==='uncertain')return '需要补充操作信息，请核对下方提示。';
  return '已查阅平台指引，未调用模型。';
 }
 if(articleDeliveryStatus(answer)==='partial')return '本次仅交付部分解读。'+articleGaps(answer)+'。请核对下方说明。';
 const output=answer?.meta?.provenance?.webOutput;
 if(answer?.meta?.sourceStatus==='snapshot'&&output?.review?.frozen&&output.review.narrative?.items?.length)
  return output.review.narrative.items.some(item=>item.withheld)?'部分概括待核对，已保留原句。':'综述已生成，可逐篇核对原句。';
 if(answer?.meta?.sourceStatus==='snapshot'&&output?.review?.profileVersion===2)
  return '已按摘要整理试验，未核实的分组请查阅原文。';
 if(answer?.meta?.sourceStatus==='snapshot'&&output?.review?.profileVersion===1&&output.review.rows.some(r=>r.profile))
  return '已按摘要比较试验分组，可逐篇核对原文。';
 const status=output?.status;
 return answer?.meta?.sourceStatus==='restricted'?'此回答的依据已无法核验。':status==='no-supported-claims'?'未找到足够的原文依据。':status==='candidate-only'?'本次仅提供检索候选，未完成正文解读。':status==='partial'?'已交付可读取部分，未读取范围请核对回答。':'本次回答已完成。';
}
export default function AgentMessages({reviewContext,messages=[],jobs=[],onEvidence,media}){
 return messages.filter(m=>['user','assistant'].includes(m.role)).map(m=><article key={m.id} tabIndex={m.role==='assistant'?-1:undefined} className={'agent-message '+(m.role==='assistant'?'hub-agent-answer':'agent-user-message')} aria-label={m.role==='user'?'我的问题':'科研 Agent 回答'}>
  <b>{m.role==='user'?'我的问题':'科研 Agent'}</b>{m.role==='user'&&m.meta?.hubCommand?.networkIntent?.enabled&&<small className="agent-network-label">智能搜索</small>}{m.role==='assistant'&&m.meta?.studyContext&&<StudyConditions value={m.meta.studyContext} researchTopic={m.meta.provenance?.webOutput?.review?.topic}/>}{m.meta?.sourceStatus==='current'&&m.meta.provenance?.videoEvidence?<VideoChatAnswer message={m} media={media}/>:<AnswerBody m={m}/>}
  {m.role==='assistant'&&m.meta?.sourceStatus==='current'&&m.meta.provenance?.hubSources?.length>0&&
   m.meta.provenance.hubSources.every(s=>s.trialMatch==='indirect'||s.trialMatch==='context')&&
   <p>本批资料不足以确认目标人群和干预的直接试验证据，请核对原文与适用范围。</p>}
  {m.role==='assistant'&&m.meta?.sourceStatus==='current'&&m.meta.platformGuide&&
   <p className="agent-guide-links">{guideLinks(m.meta.platformGuide).map(({label,href})=>
    <a key={href} href={href} target="_blank" rel="noopener noreferrer">{label}</a>)}</p>}
  {m.role==='assistant'&&m.meta?.pairedLookup&&reviewContext?.sessionId&&<AgentPaired key={reviewContext.sessionId+m.id} context={reviewContext} messageId={m.id}/>}
  {m.role==='user'&&jobs.filter(j=>j.userMessageId===m.id).map(j=>
   ['queued','processing'].includes(j.status)?<AgentProgress key={j.id} job={j}/>:<p role="status" key={j.id}>{j.status==='failed'?(j.errorMessage==='HUB_TOPIC_EMPTY'&&m.meta?.reviewOffer&&reviewContext?.search?'当前领域未找到匹配资料。问题已保留，未调用模型。':agentFailureMessage(j)):j.status==='completed'?completionLabel(j,messages):'正在处理，完成后自动显示回答；可继续输入下一条指令。'}</p>)}
  {m.role==='user'&&jobs.filter(j=>j.userMessageId===m.id).map(j=>
   <ReviewPapers key={'papers-'+j.id} job={j} answer={messages.find(a=>a.id===j.assistantMessageId)}/>)}
  {m.role==='user'&&m.meta?.reviewOffer&&<ReviewOffer message={m} action={reviewContext?.search} disabled={reviewContext?.disabled||reviewContext?.quotaBlocked}/>}
  {m.role==='assistant'&&m.meta?.provenance?.webOutput?.review&&<ResearchReview message={m} context={reviewContext}/>}
  {m.role==='assistant'&&m.meta?.sourceStatus==='current'&&(m.meta.provenance?.videoEvidence?null:m.meta.provenance?.researchDataEvidence?<ResearchDataSources evidence={m.meta.provenance.researchDataEvidence}/>:m.meta.provenance?.privateMaterialEvidence?<PrivateMaterialSources evidence={m.meta.provenance.privateMaterialEvidence}/>:m.meta.provenance?.literatureEvidence?<LiteratureSources evidence={m.meta.provenance.literatureEvidence}/>:m.meta.provenance?.articleEvidence&&onEvidence?<button type="button" onClick={()=>onEvidence(m)}>查看引用依据</button>:m.meta.provenance?.hubSources?.map((s,i)=><p key={i}>{s.externalDocumentId?<span>{s.title} · {s.sourceName} · 仅元数据</span>:<a href={'/pages/e02/?recordId='+encodeURIComponent(s.pmcRecordId||s.sourceRecordId)}>[{s.index??i+1}] {s.title}</a>}</p>))}
 </article>);
}

function AnswerBody({m}){
 const {text,rows,appendix}=articleReadout(m);
 return <>
  <Markdown allowImages={false} headingOffset={2} trustedLinks={m.role==='assistant'&&m.meta?.sourceStatus==='snapshot'?[...(m.meta.provenance?.webEvidence?.sources??[]).map(s=>s.url),...(m.meta.provenance?.webEvidence?.tools??[]).filter(t=>t.status==='failed').map(t=>t.requestedUrl)]:researchDesignLinks(m)}>{trialAnswer(m,visibleAnswer(m,text))}</Markdown>
  {!!rows.length&&<section aria-label="原表选行">
  {rows.map((row,i)=><React.Fragment key={row.id}>
    {(!i||row.title!==rows[i-1].title)&&<strong>原表选行 · {row.title}</strong>}
    <p><strong>{row.name}</strong><br/>
    {row.entries.map(({heading,value},index)=><React.Fragment key={index}>
      {index?' · ':''}{heading} {value||'（原格为空）'}
    </React.Fragment>)}
    </p>
  </React.Fragment>)}
  </section>}
  {appendix&&<details><summary>核对原文数值依据</summary><Markdown allowImages={false} headingOffset={2} trustedLinks={[]}>{appendix}</Markdown></details>}
 </>;
}
