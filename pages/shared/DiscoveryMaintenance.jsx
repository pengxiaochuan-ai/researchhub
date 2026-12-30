import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {recoverDiscoveryWrite,safeDiscoverySource} from '../../src/hub-discovery-session.js';
import {MAX_OPPORTUNITY_SOURCES,prepareOpportunityEvidence} from '../../src/discovery-opportunity-evidence.js';

function sourceRow(record = { label: '', url: '' }) {
  return { ...record, checkedUrl: record.url, key: crypto.randomUUID() };
}

function OpportunityEvidenceFields({ sources, onChange }) {
  function update(index, key, value) {
    onChange(sources.map((source, position) => position === index ? { ...source, [key]: value } : source));
  }

  return <fieldset>
    <legend>研究来源</legend>
    {sources.map((source, index) => <fieldset key={source.key}>
      <legend>来源 {index + 1}</legend>
      <label>来源名称<input value={source.label} maxLength={300} onChange={event => update(index, 'label', event.target.value)}/></label>
      <label>来源网址<input type="url" value={source.url} onChange={event => update(index, 'url', event.target.value)}/></label>
      {sources.length > 1 && <div className="wf-toolbar">
        <Button type="button" aria-label={`移除第 ${index + 1} 条来源`} onClick={() => onChange(sources.filter(row => row.key !== source.key))}>移除来源</Button>
      </div>}
    </fieldset>)}
    <div className="wf-toolbar">
      <Button type="button" disabled={sources.length >= MAX_OPPORTUNITY_SOURCES} onClick={() => onChange([...sources, sourceRow()])}>添加来源</Button>
    </div>
  </fieldset>;
}
function StudyPicker({api,value,onChange}){
 const [query,setQuery]=useState(''),[rows,setRows]=useState([]),[error,setError]=useState('');
 const [selected,setSelected]=useState(null),[searching,setSearching]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  setError('');setSearching(true);setRows([]);
  const timer=setTimeout(()=>{
   api.studyOptions(query,controller.signal).then(items=>{
    if(controller.signal.aborted)return;
    setRows(items);
    const match=items.find(item=>item.id===value);
    if(match)setSelected(match);
   }).catch(e=>{if(!controller.signal.aborted)setError(e.message);})
    .finally(()=>{if(!controller.signal.aborted)setSearching(false);});
  },query?240:0);
  return()=>{clearTimeout(timer);controller.abort();};
 },[api,query,value]);
 const chosen=selected?.id===value?selected:null;
 return <div className="rh-study-picker">
   <label>关联研究<input type="search" name="study" onKeyDown={event=>{if(event.key==='Enter')event.preventDefault();}} maxLength={200} aria-label="搜索关联研究" placeholder="输入课题名称或研究问题" value={query} onChange={e=>setQuery(e.target.value)}/></label>
   {chosen&&<p>已关联 · {chosen.title}</p>}
   {error?<p role="alert">{error}</p>:searching?<p role="status">正在查找研究…</p>:
    (!chosen||query)&&<div className="rh-study-options">
     {rows.length?rows.map(item=><button type="button" key={item.id} onClick={()=>{setSelected(item);setQuery('');onChange(item.id);}}>{item.title}</button>):
       <span role="status">{query?'没有匹配的研究，请调整关键词。':'暂无可关联的研究。'}</span>}
    </div>}
 </div>;
}
const blank=()=>({title:'',summary:'',question:'',gap:'',tags:'',researchType:'',status:'',organization:'',contactUrl:'',evidenceUrl:'',evidenceLabel:'',sources:[sourceRow()],studyId:'',statement:'',referenceUrl:'',confirmed:false,reason:''});
function values(item){const p=item?.payload??{},source=p.evidence?.[0]??{},auth=item?.authorizationRef??{};return {...blank(),...p,tags:(p.tags??[]).join('，'),evidenceUrl:source.url??'',evidenceLabel:source.label??'',sources:p.evidence?.length?p.evidence.map(sourceRow):[sourceRow()],studyId:item?.studyId??'',statement:auth.statement??'',referenceUrl:auth.referenceUrl??'',confirmed:false};}
export default function DiscoveryMaintenance({api,kind,onChanged}){
 const form=useRef(null);
 const [state,setState]=useState({status:'checking',items:[]}),[selected,setSelected]=useState(null),[draft,setDraft]=useState(blank),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState(null),[dirty,setDirty]=useState(false),[unknown,setUnknown]=useState(false);const pending=useRef(null),newDraftId=useRef(null);const sequence=useRef(0),writing=useRef(false),alive=useRef(true),identity=useRef(''),identityPending=useRef(false);
 async function load(){const token=++sequence.current;setState({status:'checking',items:[]});try{const permission=await api.list(kind,{pageSize:1});if(!alive.current||token!==sequence.current)return;if(permission.capabilities?.manage!==true){setState({status:'denied',items:[]});return;}const result=await api.list(kind,{admin:true,pageSize:50});if(alive.current&&token===sequence.current)setState({...result,status:'allowed'});}catch(error){if(alive.current&&token===sequence.current)setState({status:[401,403,404].includes(error.status)?'denied':'error',items:[],message:error.message});}}
 async function more(){const token=sequence.current;setNotice('');try{const result=await api.list(kind,{admin:true,pageSize:50,page:(state.page??1)+1});if(alive.current&&token===sequence.current)setState(old=>({...result,status:'allowed',items:[...new Map([...old.items,...result.items].map(item=>[item.id,item])).values()]}));}catch(error){if(alive.current&&token===sequence.current){setNotice(error.message);if([401,403].includes(error.status)){setState({status:'denied',items:[]});setSelected(null);setDraft(blank());setDirty(false);}}}}
 useEffect(()=>{alive.current=true;load();const changed=event=>{if(event.type==='qiyan:user-change'){const user=event.detail??{};if(['checking','unavailable'].includes(user.status)){identityPending.current=true;sequence.current++;setState({status:'checking',items:[]});setConfirm(null);return;}const key=(user.id??user.accountId??'anonymous')+'|'+(user.authVersion??'');if(key===identity.current){if(identityPending.current){identityPending.current=false;load();}return;}identity.current=key;identityPending.current=false;}sequence.current++;pending.current=null;newDraftId.current=null;setUnknown(false);setSelected(null);setDraft(blank());setDirty(false);setOpen(false);setConfirm(null);setState({status:'checking',items:[]});load();};const visible=()=>{if(document.visibilityState==='visible'&&!writing.current)load();};window.addEventListener('focus',visible);window.addEventListener('online',visible);document.addEventListener('visibilitychange',visible);window.addEventListener('qiyan:auth-changed',changed);window.addEventListener('qiyan:user-change',changed);return()=>{alive.current=false;sequence.current++;window.removeEventListener('qiyan:auth-changed',changed);window.removeEventListener('qiyan:user-change',changed);window.removeEventListener('focus',visible);window.removeEventListener('online',visible);document.removeEventListener('visibilitychange',visible);};},[]);
 useEffect(()=>{const leave=event=>{if(dirty){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',leave);return()=>window.removeEventListener('beforeunload',leave);},[dirty]);
 function choose(item){pending.current=null;setUnknown(false);newDraftId.current=item?.id??null;setSelected(item);setDraft(values(item));setDirty(false);setNotice('');setConfirm(null);}
 function preparePublish(){
  const field=(name,message)=>{
    setNotice(message);
    const node=form.current?.querySelector('[name="'+name+'"]');
    node?.focus();node?.scrollIntoView({block:'center'});
  };
  if(kind==='related-studies'){
   if(!draft.studyId)return field('study','请选择关联研究。');
   if(!safeDiscoverySource(draft.evidenceUrl))return field('evidenceUrl','请填写有效的 HTTPS 来源网址。');
   if(draft.contactUrl.trim()&&!safeDiscoverySource(draft.contactUrl))return field('contactUrl','请核对公开联系网址，应为 HTTPS 地址。');
  }
  if(!draft.statement.trim())return field('statement','请填写公开授权说明。');
  if(!safeDiscoverySource(draft.referenceUrl))return field('referenceUrl','请填写有效的 HTTPS 授权依据网址。');
  if(!draft.confirmed)return field('confirmed','请先核对本次发布的来源与公开展示授权。');
  setNotice('');setConfirm({action:'publish'});
 }
 async function mutate(action){if(writing.current||unknown)return;
  let opportunityEvidence;
  if(kind==='opportunities'&&action!=='withdraw'){
   try{opportunityEvidence=prepareOpportunityEvidence(draft.sources,new Date().toISOString());}
   catch(error){setConfirm(null);setNotice(error.message);return;}
  }
  const token=sequence.current;writing.current=true;setBusy(true);setNotice('');const payload={title:draft.title.trim(),summary:draft.summary.trim(),tags:draft.tags.split(/[，,]/).map(x=>x.trim()).filter(Boolean),evidence:kind==='opportunities'?(opportunityEvidence??[]):draft.evidenceUrl?[{label:draft.evidenceLabel.trim()||'来源依据',url:draft.evidenceUrl.trim(),accessedAt:new Date().toISOString()},...(draft.evidence??[]).slice(1)]:[]};if(kind==='opportunities')Object.assign(payload,{question:draft.question.trim(),gap:draft.gap.trim()});else Object.assign(payload,{researchType:draft.researchType.trim(),status:draft.status.trim(),organization:draft.organization.trim(),contactUrl:draft.contactUrl.trim()});
 try{const id=selected?.id??(newDraftId.current??=('discovery-'+crypto.randomUUID())),body={expectedVersion:selected?.version??0,action,payload,reason:draft.reason.trim(),...(kind==='related-studies'?{studyId:draft.studyId.trim()}:{}),...(action!=='withdraw'?{authorizationRef:{confirmed:action==='publish'&&draft.confirmed,statement:draft.statement.trim(),referenceUrl:draft.referenceUrl.trim()}}:{})};pending.current={id,expectedVersion:body.expectedVersion};const result=await api.save(kind,id,body);if(!alive.current||token!==sequence.current)return;choose(result.item);if(action==='save')setDraft(value=>({...value,statement:draft.statement.trim(),referenceUrl:draft.referenceUrl.trim(),confirmed:false}));setNotice(action==='publish'?'已发布，可在当前列表核对。':action==='withdraw'?'已撤回，当前列表不再展示。':'草稿已保存。');setConfirm(null);await load();onChanged?.();}catch(error){if(alive.current&&token===sequence.current){setConfirm(null);if(error.unknown)setUnknown(true);setNotice(error.unknown?'结果尚未确认。请先重新读取，核对原记录后再操作。':error.message);if([401,403].includes(error.status)){setSelected(null);setDraft(blank());setDirty(false);setState({status:'denied',items:[]});}else if([404,409].includes(error.status))await load();}}finally{writing.current=false;if(alive.current)setBusy(false);}}
 async function recover(){if(!pending.current||writing.current)return;const token=sequence.current;writing.current=true;setBusy(true);try{const result=await recoverDiscoveryWrite(api,kind,pending.current);if(!alive.current||token!==sequence.current)return;if(result.item)setSelected(result.item);setUnknown(false);pending.current=null;setNotice(result.state==='not-found'?'未查到原记录，输入已保留，可再次保存到同一记录。':result.state==='changed'?'原记录已有保存或更新，当前输入保留，请核对后继续。':'未发现版本变化，当前输入保留，请核对后继续。');await load();}catch(error){if(alive.current&&token===sequence.current)setNotice(error.message);}finally{writing.current=false;if(alive.current)setBusy(false);}}
 if(state.status==='denied'||state.status==='checking')return null;
 if(state.status==='error')return <section className="wf-panel"><p role="alert">内容维护暂时无法读取。{state.message}</p><Button onClick={load}>重新读取</Button></section>;
 const fields=kind==='opportunities'?[['title','机会标题'],['summary','机会简介'],['question','研究问题'],['gap','研究缺口']]:[['title','研究名称'],['summary','公开简介'],['researchType','研究类型'],['status','研究状态'],['organization','所属机构'],['contactUrl','公开联系网址']];
 return <section className="wf-panel rh-discovery-maintenance"><Button onClick={()=>setOpen(value=>!value)} aria-expanded={open}>维护{kind==='opportunities'?'研究机会':'相关研究简介'}</Button>{open&&<><div className="wf-toolbar"><label>选择内容<select aria-label="选择维护内容" disabled={busy} value={selected?.id??''} onChange={event=>{const item=state.items.find(row=>row.id===event.target.value)??null;dirty?setConfirm({switchTo:item}):choose(item);}}><option value="">新增内容</option>{state.items.map(item=><option key={item.id} value={item.id}>{item.payload?.title||item.title||'未命名内容'} · {({draft:'草稿',published:'已发布',withdrawn:'已撤回'})[item.publicationStatus]||'待核对'}</option>)}</select></label><Button disabled={busy} onClick={load}>重新读取</Button>{state.items.length<state.total&&<Button disabled={busy} onClick={more}>查看更多维护记录</Button>}</div><form ref={form} className="wf-form-grid" onSubmit={event=>{event.preventDefault();mutate('save');}} onChange={e=>{setDirty(true);if(e.target.name!=='confirmed'&&draft.confirmed)setDraft(v=>({...v,confirmed:false}));}}><fieldset disabled={busy}>{kind==='related-studies'&&<StudyPicker key={selected?.id??'new'} api={api} value={draft.studyId} onChange={studyId=>{setDraft(current=>({...current,studyId,confirmed:false}));setDirty(true);}}/>}{fields.map(([key,label])=><label key={key}>{label}{['summary','question','gap'].includes(key)?<textarea rows="3" value={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.value})}/>:<input name={key} required={key==='title'} type={key==='contactUrl'?'url':'text'} value={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.value})}/>}</label>)}<label>关键词（逗号分隔）<input value={draft.tags} onChange={e=>setDraft({...draft,tags:e.target.value})}/></label>{kind==='opportunities'?<OpportunityEvidenceFields sources={draft.sources} onChange={sources=>{setDraft(current=>({...current,sources}));setDirty(true);}}/>:<><label>来源名称<input value={draft.evidenceLabel} onChange={e=>setDraft({...draft,evidenceLabel:e.target.value})}/></label><label>来源网址<input name="evidenceUrl" type="url" value={draft.evidenceUrl} onChange={e=>setDraft({...draft,evidenceUrl:e.target.value})}/></label></>}<label>公开授权说明（发布必填）<textarea name="statement" maxLength={2000} value={draft.statement} onChange={e=>setDraft({...draft,statement:e.target.value})}/></label><label>授权依据网址（发布必填）<input name="referenceUrl" maxLength={2048} type="url" value={draft.referenceUrl} onChange={e=>setDraft({...draft,referenceUrl:e.target.value})}/></label><label className="rh-discovery-check"><input name="confirmed" type="checkbox" checked={draft.confirmed} onChange={e=>setDraft({...draft,confirmed:e.target.checked})}/>我已核对来源与公开展示授权</label><label>操作说明<textarea value={draft.reason} onChange={e=>setDraft({...draft,reason:e.target.value})}/></label><div className="wf-toolbar"><Button type="submit" disabled={unknown} loading={busy}>保存草稿</Button><Button disabled={busy||unknown} onClick={preparePublish}>发布</Button>{selected?.publicationStatus==='published'&&<Button disabled={busy||unknown} onClick={()=>setConfirm({action:'withdraw'})}>撤回</Button>}</div></fieldset></form>{unknown&&<Button disabled={busy} onClick={recover}>核对上次操作</Button>}{notice&&<p role="status">{notice}</p>}</>}{confirm&&<ConfirmDialog title={'switchTo'in confirm?'放弃尚未保存的修改？':confirm.action==='publish'?'发布此内容？':'撤回此内容？'} confirmLabel={'switchTo'in confirm?'放弃修改':confirm.action==='publish'?'确认发布':'确认撤回'} danger={confirm.action!=='publish'} busy={busy} onCancel={()=>setConfirm(null)} onConfirm={()=>'switchTo'in confirm?choose(confirm.switchTo):mutate(confirm.action)}><p>{'switchTo'in confirm?'当前未保存的修改将丢失。':confirm.action==='publish'?'发布后可按公开范围查看此内容，请确认来源、版本和授权已核对。':'撤回后将不再向浏览者展示此内容，历史记录保留。'}</p></ConfirmDialog>}</section>;
}
