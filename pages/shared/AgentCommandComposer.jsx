import {conversationIntent} from '../../src/guide-conversation.js';
import {asksForIntroduction} from '../../src/platform-guide-intent.js';
import {PersonalTokenQuota,usePersonalWarning} from './PersonalTokenQuota.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {researchQuestion} from '../../server/ai-agent/research-question.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {ArrowUp} from 'lucide-react';
import './agent-command-composer.css';
import AgentQuestion from './AgentQuestion.jsx';
import {Button} from './Components.jsx';
import useAgentCommands from './useAgentCommands.js';
import {useRecordAgentHistory} from './AgentHistory.jsx';
import {belowGenerationReserve,isConditionLookupOnly} from '../../src/agent-condition-intent.js';
import {agentCommandView} from '../../src/agent-command-view.js';
import {agentQuestionError,agentQuestionLength,AGENT_QUESTION_MAX_CHARACTERS} from '../../src/agent-question.js';
export default function AgentCommandComposer({children,guideContext=false,offerPublicTrials=false,visitUploadAvailable=false,reviewRef,client,sessionId,paused=false,unavailable=false,inputUnavailable=unavailable,checkingMaterials=false,running=false,onRefresh,getSession,onPendingChange,onDirtyChange,initialQuestion='',label='研究问题',inputId='hub-agent-question',quota,networkIntent,studyOnlyContext=false}){
 const [question,setQuestion]=useState(initialQuestion),[editing,setEditing]=useState(null),[editText,setEditText]=useState(''),[mutating,setMutating]=useState(false);
 useEffect(()=>{onDirtyChange?.(Boolean(question.trim()||editing));},[question,editing,onDirtyChange]);
 useEffect(()=>()=>onDirtyChange?.(false),[onDirtyChange]);
 const currentQuestion=useRef(question),composing=useRef(false);currentQuestion.current=question;
 const commands=useAgentCommands({client,sessionId,paused:paused||unavailable,onRefresh});
 const recordHistory=useRecordAgentHistory();
 const blocked=paused||unavailable||commands.restricted;
 const {primary,waiting}=agentCommandView({...commands,restricted:blocked},running,editing?.id);
 useEffect(()=>{onPendingChange?.(primary);},[primary,onPendingChange]);
 useEffect(()=>()=>onPendingChange?.(null),[onPendingChange]);
 const pending=waiting.filter(i=>i.status==='waiting'),clarifying=waiting.filter(i=>i.status==='paused'&&i.pauseCode==='HUB_SKILL_CLARIFICATION'),stopped=waiting.filter(i=>i.status==='paused'&&i.pauseCode!=='HUB_SKILL_CLARIFICATION');
 const counts=[['等待执行',pending.length],['需要补充',clarifying.length],['已暂停',stopped.length]].filter(([,count])=>count>0);
 const questionError=agentQuestionLength(question)>AGENT_QUESTION_MAX_CHARACTERS?agentQuestionError(question):'';
 const editError=agentQuestionLength(editText)>AGENT_QUESTION_MAX_CHARACTERS?agentQuestionError(editText):'';
 const studyConditionsOnly=studyOnlyContext&&networkIntent?.enabled===false&&quota?.studyConditionsOnly===true&&
  belowGenerationReserve(quota)&&!running&&!editing&&!waiting.length&&isConditionLookupOnly(question);
 const guideOnly=guideContext&&!studyConditionsOnly&&networkIntent?.enabled===false&&quota?.studyConditionsOnly===true&&
  belowGenerationReserve(quota)&&!running&&!editing&&!waiting.length&&(asksForIntroduction(question)||Boolean(conversationIntent(question)));
 const warning=usePersonalWarning(quota);
 const quotaMessage=belowGenerationReserve(quota)&&warning?warning:quota?.message;
 const description=[questionError&&inputId+'-error',quota?.blocked&&inputId+'-quota'].filter(Boolean).join(' ')||undefined;
 const cannotSend=blocked||Boolean(quota?.blocked&&!studyConditionsOnly&&!guideOnly)||commands.sending||commands.uncertain||Boolean(agentQuestionError(question));
 React.useImperativeHandle(reviewRef,()=>async (original,enabled=true)=>{
  if(blocked||quota?.blocked||commands.sending||commands.uncertain||running||!sessionId)return false;
  return commands.submit(original,getSession,confirmed=>recordHistory?.(confirmed),{enabled});
 });
 const [trialPrompt,setTrialPrompt]=useState(null);
 const mayOffer=offerPublicTrials&&!guideOnly&&!networkIntent?.enabled&&!waiting.length&&!running&&!editing;
 const showTrialPrompt=mayOffer&&trialPrompt?.question===question&&trialPrompt.sessionId===sessionId;
 const send=async intent=>{
  setTrialPrompt(null);
  if(cannotSend)return;
  const original=question;
  await commands.submit(original,getSession,confirmed=>{
   if(currentQuestion.current===original)setQuestion('');
   recordHistory?.(confirmed);
  },intent,studyConditionsOnly,guideOnly,guideContext&&!studyConditionsOnly&&conversationIntent(question)?(studyOnlyContext?'study':'general'):undefined);
 };
 const submit=event=>{
  event.preventDefault();
  if(cannotSend)return;
  // Use the same conservative parser as the server. No network or session
  // creation is needed to show this choice, and consent is per command.
  if(mayOffer&&/随机|RCT/i.test(question)){
   const plan=researchQuestion(question);
   if(plan?.designs?.includes('rct')&&!plan.indexes.includes('trials')){
    setTrialPrompt({question,sessionId});
    return;
   }
  }
  return send(networkIntent);
 };
 const keyDown=event=>{
  if(event.key!=='Enter'||event.shiftKey||composing.current||event.nativeEvent.isComposing||event.keyCode===229)return;
  event.preventDefault();if(!event.repeat&&!cannotSend)event.currentTarget.form.requestSubmit();
 };
 const save=async()=>{if(!editing||mutating||agentQuestionError(editText))return;setMutating(true);try{if(await commands.edit(editing,editText))setEditing(null);}finally{setMutating(false);}};
 return <>
  {showTrialPrompt&&<ConfirmDialog title="在哪里查找随机对照试验？" danger={false}
   confirmLabel="仅本次检索公开文献" confirmDisabled={cannotSend}
   onConfirm={()=>send({enabled:true})} onCancel={()=>setTrialPrompt(null)}>
   <p>公开检索只使用疾病、干预和试验类型等检索词。只查领域资料时，范围限于你有权查看的内容。两种方式生成回答都会消耗本人额度。</p>
   <Button disabled={cannotSend} onClick={()=>send(networkIntent)}>只查领域资料</Button>
  </ConfirmDialog>}
  {!!waiting.length&&<section className="agent-command-queue" aria-label="待执行指令">
   <div className="agent-command-heading"><b>{counts.map(([label,count],index)=><React.Fragment key={label}>{index>0?' / ':''}<span>{label} · {count}</span></React.Fragment>)}</b>{commands.paused&&<Button onClick={commands.resume} disabled={paused||unavailable}>继续队列</Button>}</div>
   {commands.uncertain&&<p role="alert">执行状态尚未确认，后续指令保持等待。</p>}
   <ol>{waiting.map((item,index)=><li key={item.id}>
    <div className="agent-command-label"><span>{item.status==='paused'?(item.pauseCode==='HUB_SKILL_CLARIFICATION'?'需要补充':'已暂停'):item.status==='waiting'?'等待 '+(pending.findIndex(i=>i.id===item.id)+1):'已开始执行'}</span><div>
     <Button onClick={()=>{setEditing(item);setEditText(item.text);}} disabled={paused||unavailable||!['waiting','paused'].includes(item.status)}>编辑</Button>
     <Button onClick={()=>commands.cancel(item)} disabled={paused||unavailable||!['waiting','paused'].includes(item.status)}>删除</Button>
    </div></div>
    {item.networkIntent?.enabled&&<small className="agent-network-label">智能搜索</small>}
    {editing?.id===item.id?<><AgentQuestion aria-label="修改待执行指令" value={editText} aria-invalid={Boolean(editError)} aria-describedby={editError?inputId+'-edit-error':undefined} onChange={e=>setEditText(e.target.value)} disabled={paused||unavailable}/>{editError&&<p id={inputId+'-edit-error'} role="alert">{editError}</p>}<div className="agent-command-actions"><Button onClick={()=>setEditing(null)}>取消修改</Button><Button onClick={save} disabled={mutating||paused||unavailable||Boolean(agentQuestionError(editText))||!['waiting','paused'].includes(item.status)}>保存修改</Button></div></>:<p>{item.text}</p>}
    {item.errorMessage&&<p role="alert">{item.errorMessage}</p>}
   </li>)}</ol>
  </section>}
  {commands.clarification&&<p role="alert">{commands.clarification}</p>}
  {commands.error&&(!commands.uncertain||commands.restricted)&&<p role="alert">{commands.error} <Button onClick={commands.refresh} disabled={paused||unavailable}>重新获取状态</Button></p>}
  <PersonalTokenQuota quota={quota} commands={commands} running={running}/>
  <form className="agent-question-form" onSubmit={submit}><label htmlFor={inputId}>{label}</label>
   <AgentQuestion id={inputId} value={question} aria-invalid={Boolean(questionError)} aria-describedby={description} onChange={e=>{commands.clearClarification();setQuestion(e.target.value);}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onKeyDown={keyDown} placeholder="请输入研究问题" disabled={paused||inputUnavailable||commands.restricted}/>
   {questionError&&<p id={inputId+'-error'} role="alert">{questionError}</p>}
   {quota?.blocked&&<p id={inputId+'-quota'} role="status">{guideOnly?'仅查看助手介绍或操作指引，不联网、不使用生成额度。':studyConditionsOnly?'生成回答的额度不足。可以核对当前课题条件，不联网、不调用模型。':visitUploadAvailable?'访视原件仍可上传并核对归档。'+quotaMessage:quotaMessage}</p>}
   {guideContext&&!quota?.blocked&&!networkIntent?.enabled&&conversationIntent(question)==='guide'&&
    <p role="status">操作不明确时，可能使用少量 Token 匹配帮助主题。</p>}
   {checkingMaterials&&question.trim()&&!commands.sending&&!commands.uncertain&&!quota?.blocked&&<p role="status">正在核对会话资料，问题尚未发送。请在发送按钮亮起后发送。</p>}
   {commands.sending&&<p role="status">正在确认提交…</p>}
   <div className="agent-question-actions">
    {children}
    <Button className="agent-question-submit" type="submit" primary disabled={cannotSend} aria-label="发送" title="发送（Enter），换行（Shift+Enter）" aria-busy={commands.sending}>
     <ArrowUp aria-hidden="true"/>
    </Button>
   </div>
  </form>
  {commands.uncertain&&!commands.restricted&&!commands.sending&&<p role="status">
   {commands.retryReady?<>暂未查到受理记录。原问题已保留，重试沿用原编号，不会重复提交。<Button onClick={commands.retryOriginal} disabled={paused||unavailable||quota?.blocked}>用原编号重试</Button></>:
    <>正在核对发送结果。原问题已保留，不会自动重发。<Button onClick={commands.refresh} disabled={paused||unavailable}>重新获取状态</Button></>}
  </p>}
 </>;
}
