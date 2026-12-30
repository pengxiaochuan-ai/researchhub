import React,{createContext,useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ChevronDown,FolderOpen,Search,X} from 'lucide-react';
import AgentHistoryRow from './AgentHistoryRow.jsx';
import {groupAgentHistory,applyHistoryCommand} from '../../src/agent-history-timeline.js';
import {historyBody,historyKey,historyPage,historyProjects} from '../../src/agent-history-search.js';
import './agent-history-search.css';

const HistoryContext=createContext(null);
const empty=()=>({items:[],page:0,kind:'loading'});
export function AgentHistoryProvider({children,user,navigate,refreshKey=0}){
 const [state,setState]=useState(empty),request=useRef(0),scroll=useRef(0),updates=useRef(new Map());
 const [filter,setFilter]=useState({keyword:'',project:''});
 const projects=useMemo(()=>historyProjects(user),[user]);
 const mergeRecords=useCallback(items=>{for(const record of updates.current.values())items=applyHistoryCommand(items,record);return items;},[]);
 const recordCommand=useCallback(record=>{
  if(!record?.sessionId||typeof record.text!=='string'||!Number.isFinite(new Date(record.createdAt).getTime()))return;
  const previous=updates.current.get(record.sessionId),next={...record,text:previous?.text??record.text};updates.current.set(record.sessionId,next);
  setState(s=>({...s,items:applyHistoryCommand(s.items,next)}));
 },[]);
 return <HistoryContext.Provider value={{state,setState,request,navigate,refreshKey,scroll,recordCommand,mergeRecords,projects,filter,setFilter}}>{children}</HistoryContext.Provider>;
}
export const useRecordAgentHistory=()=>useContext(HistoryContext)?.recordCommand;

export default function AgentHistory({client,paused,selectedId,refreshKey}){
 const {state,setState,request,navigate,refreshKey:revision,scroll,mergeRecords,projects,filter,setFilter}=useContext(HistoryContext);
 const [attempt,setAttempt]=useState(0),[composing,setComposing]=useState(false);
 const heading=useRef(null),input=useRef(null);
 // When switching sessions, revalidate the loaded pages before replacing the list.
 const previousPages=useRef(state.page);
 const [expanded,setExpanded]=useState(()=>!selectedId&&!globalThis.matchMedia?.('(max-height:640px)').matches);
 useEffect(()=>{if(selectedId)setExpanded(false);},[selectedId]);
 const project=projects.get(filter.project),keyword=filter.keyword.trim();
 const filtered=Boolean(filter.project||filter.keyword);
 useLayoutEffect(()=>{
  const pane=heading.current?.closest('.conversationList');if(!pane)return;
  pane.scrollTop=scroll.current;
  const save=()=>{scroll.current=pane.scrollTop;};
  pane.addEventListener('scroll',save);
  return()=>{save();pane.removeEventListener('scroll',save);};
 },[scroll]);
 const change=patch=>{
  ++request.current;
  scroll.current=0;
  const pane=heading.current.closest('.conversationList');
  if(pane)pane.scrollTop=0;
  setState(empty());
  setFilter(previous=>({...previous,...patch}));
 };
 const read=useCallback(async (page,turn,through=page)=>{
  try{
   if(filter.project&&!project)throw Object.assign(Error('无法访问此课题'),{status:403});
   const loaded=[];
   let next,unavailable=false;
   for(let n=page;n<=through;n++){
    const result=await client.post('/sessions/hub-source/history/search',historyBody(n,filter.keyword,project));
    if(request.current!==turn)return;
    next=historyPage(result,projects,n,project);
    unavailable ||= next.unavailable===true;
    loaded.push(...next.items);
    if(!next.hasMore)break;
   }
   setState(previous=>{
    const rows=page===1?loaded:[...previous.items,...loaded];
    const items=[...new Map(rows.map(row=>[row.id,row])).values()];
    return {...next,items:mergeRecords(items),kind:'ready',unavailable:unavailable||page>1&&previous.unavailable};
   });
  }catch(error){
   if(request.current!==turn)return;
   const denied=[401,403,404].includes(error?.status);
   setState(s=>!denied&&page>1?{...s,loading:false,moreError:true}:{...empty(),kind:'error'});
  }
 },[client,filter,projects,project,request,mergeRecords,setState]);
 useEffect(()=>{
  const turn=++request.current;
  if(paused||composing){setState(empty());return;}
  setState(s=>s.kind==='ready'?{...s,loading:false,moreError:false}:empty());
  const through=Math.max(1,previousPages.current);
  previousPages.current=0;
  const timer=setTimeout(()=>read(1,turn,through),keyword?260:0);
  return()=>{clearTimeout(timer);++request.current;};
 },[read,keyword,paused,composing,refreshKey,revision,attempt]);
 const more=()=>{
  setState(s=>({...s,loading:true,moreError:false}));
  void read(state.page+1,++request.current);
 };
 const refresh=()=>{setState(empty());setAttempt(x=>x+1);};
 return <>
  <button type="button" className="history-toggle" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>
   {expanded?'收起历史':'历史会话'}<ChevronDown size={16} aria-hidden="true"/>
  </button>
  <div className="history-controls" ref={heading} tabIndex={-1}>
   <div className="history-controls-heading">本人历史会话{filtered&&<button type="button" onClick={()=>change({keyword:'',project:''})}>重置</button>}</div>
   <div className="history-search"><Search size={16} aria-hidden="true"/>
    <input ref={input} type="search" placeholder="搜索会话" aria-label="搜索会话" autoComplete="off" maxLength={100}
     value={filter.keyword} onChange={e=>change({keyword:e.target.value})}
     onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}
     onKeyDown={e=>{if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.preventDefault();change({keyword:''});}}}/>
    {filter.keyword&&<button type="button" aria-label="清除关键词" onClick={()=>{change({keyword:''});input.current.focus();}}><X size={15}/></button>}
   </div>
   <div className="history-filter"><FolderOpen aria-hidden="true" size={16}/>
    <select aria-label="按课题筛选会话" title={project?.label??'全部课题'} value={filter.project} onChange={e=>change({project:e.target.value})}>
     <option value="">全部课题</option>
     {[...projects].map(([key,p])=><option key={key} value={key}>{p.label}</option>)}
    </select><ChevronDown aria-hidden="true" size={16}/>
   </div>
  </div>
  {paused||state.kind==='loading'?<p role="status">{composing?'正在输入…':'正在读取会话…'}</p>:state.kind==='error'?
   <p role="alert">暂时无法读取会话。<button onClick={refresh}>重新读取</button></p>:<>
   {state.unavailable&&<p role="status">部分历史会话暂时无法核对。<button onClick={refresh}>重新读取</button></p>}
   {!state.unavailable&&!state.items.length&&<p role="status">{filtered?'没有匹配的会话，请调整筛选条件。':'暂无历史会话。'}</p>}
   {groupAgentHistory(state.items).map(group=><section className="agent-history-group" aria-label={group.label} key={group.label}><h3>{group.label}</h3>
    {group.items.map(item=><AgentHistoryRow key={item.id} item={item} project={projects.get(historyKey(item))} selectedId={selectedId} navigate={navigate} paused={paused} fallbackFocus={heading.current} onChanged={refresh}/>)}
   </section>)}
   {state.hasMore&&<button className="history-load-more" type="button" onClick={more} disabled={state.loading||paused}>{state.loading?'正在读取…':'加载更多会话'}</button>}
   {state.moreError&&<p role="alert">读取失败，请重新加载更多。</p>}
  </>}
 </>;
}
