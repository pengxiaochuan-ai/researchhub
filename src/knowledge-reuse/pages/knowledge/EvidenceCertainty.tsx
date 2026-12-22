import {useEffect, useRef, useState, type FormEvent} from 'react';
import {api, ApiError} from '../../api/client';

export const appraisalDomains = [
  ['randomization', '随机过程', '核对分组序列、分配隐藏和基线差异。'],
  ['deviations', '偏离预定干预', '核对实际接受的干预、方案偏离及分析方法。'],
  ['missing', '缺失数据', '核对失访、退出或缺失结局的原因和处理。'],
  ['measurement', '结局测量', '核对测量方法、评估者及其是否知晓分组。'],
  ['reporting', '选择性报告', '核对预先指定的结局、时点和分析方法。'],
] as const;
export const risks = {unknown:'无法判断', low:'低风险', concerns:'存在疑虑', high:'高风险'};
export const reviewStates = {pending:'待独立复核', approved:'复核通过', returned:'已退回', withdrawn:'复核已撤销'};
export type AppraisalItem = {domain:string, risk:keyof typeof risks, reason:string, start:number, end:number};

const fields = [['population','研究人群'],['intervention','干预'],['comparator','对照'],['outcome','共同结局'],['timepoint','评价时点']] as const;
const domains = [
  ['bias','偏倚风险','结合单篇评价和各研究对结局的贡献。'],
  ['inconsistency','不一致性','比较各研究结果的方向、差异及可能原因。'],
  ['indirectness','间接性','核对人群、干预、对照、结局和时点是否适用。'],
  ['imprecision','不精确性','核对样本量、事件数、效应区间及重要差异。'],
  ['publication','发表偏倚','核对试验注册、未发表结果和选择性发表的可能。'],
] as const;
const judgements={none:'不降级',serious:'严重，降 1 级',very_serious:'非常严重，降 2 级',unknown:'依据不足'};
const grades={high:'高',moderate:'中',low:'低',very_low:'极低',ungraded:'未分级'};
type Reference={docId:string,stamp:string,revision:number,outcomeLabel:string};
type Candidate=Reference & {title:string,url:string,quote:string,label:string,version:number,located:number,
  items:AppraisalItem[],reviewNote:string};
type Study=Reference & {trialId:string,basis:string};
type Rating={domain:string,judgement:keyof typeof judgements,reason:string};
type Entry=Record<typeof fields[number][0],string> & {id:string,revision:number,state:keyof typeof reviewStates,
  mine:boolean,canReview:boolean,canWithdraw:boolean,grade:keyof typeof grades,reviewNote?:string,
  ungradedReasons:string[],studies:Study[],confirmed:boolean,domains:Rating[]};
type Result={candidates:Candidate[],entries:Entry[]};
const input='input mt-1 w-full min-w-0 max-w-full';
const button='btn-outline max-w-full whitespace-normal';
const primary='btn-primary max-w-full whitespace-normal';
const sourceKey=(s:Reference)=>JSON.stringify([s.docId,s.outcomeLabel,s.stamp,s.revision]);
const text=(data:FormData,name:string)=>String(data.get(name)??'').trim();

function Source({candidate:c}:{candidate:Candidate}){
  return <details className="min-w-0 text-sm">
    <summary className="cursor-pointer text-brand-700">核对摘录和单篇评价 · {c.located}/5 项有明确引文</summary>
    <a href={c.url} target="_blank" rel="noreferrer" className="break-all text-brand-700 underline">{c.label} · 版本 {c.version}</a>
    <blockquote className="my-2 rounded-lg bg-ink-50 p-2">{c.quote}</blockquote>
    {appraisalDomains.map(([domain,title])=>{
      const item=c.items.find(v=>v.domain===domain);
      if(!item)return null;
      return <div className="mb-2" key={domain}>
        <strong>{title} · {risks[item.risk]}</strong>
        {item.risk!=='unknown'&&<blockquote className="border-l-2 border-ink-200 pl-2">{c.quote.slice(item.start,item.end)}</blockquote>}
        <p>{item.reason}</p>
      </div>;
    })}
    <p>单篇复核意见　{c.reviewNote}</p>
  </details>;
}

function ResultSummary({entry:e}:{entry:Entry}){
  const steps=e.domains.reduce((sum,d)=>sum+(d.judgement==='very_serious'?2:d.judgement==='serious'?1:0),0);
  return <div className="grid gap-1 rounded-lg bg-ink-50 p-2 sm:p-3">
    <strong>{e.outcome} · {e.timepoint} · {reviewStates[e.state]}</strong>
    {e.grade==='ungraded'?<>
      <strong>未分级</strong>
      {e.ungradedReasons.map(reason=><p key={reason}>{reason}</p>)}
    </>:<>
      <strong>{e.state==='approved'?'证据确定性':'拟议证据确定性'} · {grades[e.grade]}</strong>
      <p>随机干预试验从高开始，五方面合计扣减 {steps} 级，最低为极低。</p>
    </>}
    {e.reviewNote&&<p>分级复核意见　{e.reviewNote}</p>}
  </div>;
}

function groupStudies(id:string,candidates:Candidate[]){
  const map=new Map<string,Candidate[]>();
  for(const c of candidates){
    if(!map.has(c.docId))map.set(c.docId,[]);
    map.get(c.docId)!.push(c);
  }
  const groups=[...map.values()];
  return groups.sort((a,b)=>Number(b[0].docId===id)-Number(a[0].docId===id));
}

type FormProps={id:string,entry?:Entry,candidates:Candidate[],busy:boolean,onSave:(body:object)=>void};
export function CertaintyForm({id,entry,candidates,busy,onSave}:FormProps){
  const groups=groupStudies(id,candidates);
  const editing=!entry||entry.mine&&['returned','withdrawn'].includes(entry.state);
  const [selected,setSelected]=useState(()=>new Map<string,string>(entry?
    entry.studies.map(s=>[s.docId,s.outcomeLabel]):[[id,groups[0]?.length===1?groups[0][0].outcomeLabel:'']]));
  const [confirmed,setConfirmed]=useState(false);
  const [error,setError]=useState('');
  const missing=!groups.some(group=>group[0].docId===id);
  const sufficient=!missing&&groups.length>=2;
  const chosen=candidates.filter(c=>selected.get(c.docId)===c.outcomeLabel);
  const incomplete=chosen.some(c=>c.located<5);
  function choose(docId:string,outcome?:string){
    const next=new Map(selected);
    if(outcome===undefined)next.delete(docId);
    else next.set(docId,outcome);
    setSelected(next);
    setConfirmed(false);
    setError('');
  }
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const action=((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null)?.value;
    if(!action||busy)return;
    setError('');
    const data=new FormData(event.currentTarget);
    const common={action,revision:entry?.revision??0,...(entry&&{id:entry.id})};
    if(action!=='submit'){
      if(action==='withdraw'?entry?.canWithdraw:entry?.canReview)onSave({...common,reviewNote:text(data,'reviewNote')});
      return;
    }
    if(!editing||!sufficient||chosen.length!==selected.size||chosen.length<2||chosen.length>10||!chosen.some(c=>c.docId===id)){
      setError('请选择 2 至 10 项研究，每篇文献选择一个可比较的结局。');
      return;
    }
    const studies=groups.flatMap((group,i)=>{
      const c=group.find(v=>selected.get(v.docId)===v.outcomeLabel);
      if(!c)return [];
      const {docId,stamp,revision,outcomeLabel}=c;
      return [{docId,stamp,revision,outcomeLabel,trialId:text(data,'trialId-'+i),basis:text(data,'basis-'+i)}];
    });
    const ids=studies.map(s=>s.trialId.normalize('NFKC').toLowerCase().replace(/[\s._\-\u2010-\u2015]/gu,''));
    if(ids.includes('')||new Set(ids).size!==studies.length){
      setError('请核对试验标识。同一试验的多篇报告只能纳入一篇。');
      return;
    }
    const question=Object.fromEntries(fields.map(([key])=>[key,text(data,key)]));
    const ratings=domains.map(([domain],i)=>({domain,judgement:text(data,'judgement-'+i),reason:text(data,'reason-'+i)}));
    onSave({...common,...question,studies,confirmed,domains:ratings});
  }
  return <form className="min-w-0 break-words" onSubmit={submit}>
    <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-3">
      {entry&&<ResultSummary entry={entry}/>}
      {!sufficient?<p role="status">{missing?'当前文献还没有复核通过的单篇结局，请先完成单篇评价。':
        '同库仅有一篇文献的结局已通过复核，至少需要两项独立研究才能提交分级。'}</p>:<>
        <h3 className="font-semibold">共同研究问题</h3>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
          {fields.map(([key,label])=><label key={key} className="min-w-0">{label}
            {editing?<input className={input} name={key} minLength={2} maxLength={100} required defaultValue={entry?.[key]} onChange={()=>setConfirmed(false)}/>:
              <span className="block font-semibold">{entry?.[key]}</span>}
          </label>)}
        </div>
      </>}
      <h3 className="font-semibold">{editing?'可用文献':'纳入研究'}{sufficient&&' · 已选 '+selected.size+' 篇'}</h3>
      {editing&&sufficient&&<p className="text-sm text-ink-600">保留当前文献，选择 2 至 10 项独立研究。每篇只选一个结局，同一试验的不同报告不能重复纳入。</p>}
      {groups.map((group,i)=>{
        const first=group[0],docId=first.docId,included=selected.has(docId);
        if(!editing&&!included)return null;
        const c=group.find(v=>v.outcomeLabel===selected.get(docId));
        const study=entry?.studies.find(s=>s.docId===docId);
        const previous=c&&study&&sourceKey(study)===sourceKey(c)?study:undefined;
        return <section key={docId} data-study-index={i} className="grid min-w-0 grid-cols-1 gap-2 rounded-lg border border-ink-200 p-2 sm:p-3">
          <label className="min-w-0 font-semibold">
            {editing&&sufficient&&<input type="checkbox" className="mr-2" name={'study-'+i}
              checked={included} disabled={docId===id||!included&&selected.size>=10}
              onChange={e=>choose(docId,e.target.checked?group.length===1?first.outcomeLabel:'':undefined)}/>}
            {docId===id?'当前文献 · ':''}{first.title}
          </label>
          {editing&&sufficient&&included&&group.length>1?<label>单篇结局
            <select name={'outcomeLabel-'+i} className={input} required value={selected.get(docId)} onChange={e=>choose(docId,e.target.value)}>
              <option value="" disabled>选择可比结局</option>
              {group.map(v=><option value={v.outcomeLabel} key={v.outcomeLabel}>{v.outcomeLabel}</option>)}
            </select>
          </label>:<p>{c?.outcomeLabel??group.map(v=>v.outcomeLabel).join('、')}</p>}
          {c&&<Source candidate={c}/>}
          {sufficient&&c&&(editing?<div className="grid min-w-0 grid-cols-1 gap-2" key={sourceKey(c)}>
            <label>试验标识<input name={'trialId-'+i} minLength={2} maxLength={100} required className={input}
              defaultValue={previous?.trialId} placeholder="登记号或可核对的独立试验标识" onChange={()=>setConfirmed(false)}/></label>
            <label>纳入依据<textarea name={'basis-'+i} minLength={4} maxLength={400} required className={input} rows={2}
              defaultValue={previous?.basis} placeholder="说明试验来源、分组及结局的可比性" onChange={()=>setConfirmed(false)}/></label>
          </div>:<><p>试验标识　{study?.trialId}</p><p>纳入依据　{study?.basis}</p></>)}
        </section>;
      })}
      {sufficient&&<>
        {editing?<label><input type="checkbox" name="confirmed" checked={confirmed} className="mr-2"
          onChange={e=>setConfirmed(e.target.checked)}/>已核实均为独立且可比的随机干预试验，并已核对完整材料。</label>:
          <p>{entry?.confirmed?'提交人已核实试验设计、独立性、可比性和完整材料。':'提交人尚未确认试验条件和完整材料。'}</p>}
        {incomplete&&<p role="status">所选研究的单篇评价仍有未判断项，本次只能记录为未分级。</p>}
        <h3 className="font-semibold">证据确定性</h3>
        {editing&&<p className="text-sm text-ink-600">若未确认试验条件或任一方面依据不足，提交后将记录为未分级。请注明缺少的依据。</p>}
        {domains.map(([domain,title,hint],i)=>{
          const item=entry?.domains.find(d=>d.domain===domain);
          return <div className="grid min-w-0 grid-cols-1 gap-2 border-t border-ink-200 pt-3" key={domain}>
            <strong>{title}</strong>
            {editing?<><p className="text-sm text-ink-600">{hint}</p>
              <select name={'judgement-'+i} defaultValue={item?.judgement??''} aria-label={title+'判断'} className={input} required>
                <option value="" disabled>选择判断</option>
                {Object.entries(judgements).map(([value,label])=><option key={value} value={value}>{label}</option>)}
              </select>
              <label>理由<textarea aria-label={title+'理由'} name={'reason-'+i} minLength={4} maxLength={400}
                rows={2} required className={input} defaultValue={item?.reason}/></label>
            </>:item&&<><p>{judgements[item.judgement]}</p><p>{item.reason}</p></>}
          </div>;
        })}
        {(entry?.canReview||entry?.canWithdraw)&&<label>分级复核意见
          <textarea name="reviewNote" required minLength={4} maxLength={400} rows={2} className={input} placeholder="说明复核依据或需要修订的内容"/>
        </label>}
        {error&&<p role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {editing&&<button className={primary} value="submit">提交分级复核</button>}
          {entry?.canReview&&<><button className={button} value="return">退回修改</button>
            <button className={primary} value="approve">复核通过</button></>}
          {entry?.canWithdraw&&<button className={button} value="withdraw">撤销复核</button>}
        </div>
      </>}
    </fieldset>
  </form>;
}

const signature=(r:Result)=>JSON.stringify(r.candidates.map(sourceKey).sort());
// A recovered database record may have a different JSON key order.
const ordered=(value:unknown):string=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
  Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
function hasCurrentSources(entry:Entry,id:string,candidates:Candidate[]){
  const current=new Set(candidates.map(sourceKey));
  return entry.studies.some(s=>s.docId===id)&&entry.studies.every(s=>current.has(sourceKey(s)));
}
type PanelProps={id:string,active:boolean,onBusy:(value:boolean)=>void,onTop:()=>void};

export function EvidenceCertainty({id,active,onBusy,onTop}:PanelProps){
  const path='/research-plan-drafts/evidence-appraisal/'+id+'/certainty';
  const [data,setData]=useState<Result|null>(null);
  const [selected,setSelected]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [retry,setRetry]=useState('');
  const [verified,setVerified]=useState(false);
  const generation=useRef(0),posting=useRef(false),uncertain=useRef<object|null>(null);
  const previous=useRef<string>();
  function display(next:Result,submitted=false){
    const entries=next.entries.filter(e=>hasCurrentSources(e,id,next.candidates));
    const changed=previous.current!==undefined&&previous.current!==signature(next);
    previous.current=signature(next);
    setData({...next,entries});
    setVerified(true);
    setRetry('');
    const pending=uncertain.current;
    const recovered=pending&&entries.find(e=>e.mine&&Object.entries(pending).every(([key,value])=>
      key==='action'||key==='revision'||ordered(e[key as keyof Entry])===ordered(value)));
    setSelected(value=>{
      if(submitted)return entries[0]?.id??null;
      if(value===''&&recovered)return recovered.id;
      if(value===''||entries.some(e=>e.id===value))return value;
      return (entries.find(e=>e.canReview)??entries[0])?.id??'';
    });
    if(uncertain.current)setNotice('已重新读取分级记录，请先核对保存状态和复核意见。');
    else if(changed)setNotice('已批准的单篇评价有变化，请按当前材料重新核对分级。');
    uncertain.current=null;
  }
  function failed(error:unknown,save?:object){
    const status=error instanceof ApiError?error.status:0;
    if(save&&status===400){
      setNotice((error as ApiError).message);
      return;
    }
    setVerified(false);
    setNotice('');
    if([401,403,404,409].includes(status)){
      setData(null);
      setRetry('分级记录、来源或访问权限已变化，请重新核对。');
    }else{
      if(save)uncertain.current=save;
      setRetry(uncertain.current?'暂时无法确认是否已保存。请先核对记录，不会自动再次提交。':'暂时无法读取分级材料，请重新核对。');
    }
  }
  async function reload(){
    if(!active||posting.current||document.hidden)return;
    const marker=++generation.current;
    try{
      const next=await api.get<Result>(path);
      if(marker===generation.current)display(next);
    }catch(e){if(marker===generation.current)failed(e);}
  }
  useEffect(()=>{
    setVerified(false);
    if(!active)return;
    const refresh=()=>{
      if(document.hidden){
        if(!posting.current)generation.current++;
        setVerified(false);
      }else void reload();
    };
    refresh();
    const timer=window.setInterval(reload,30000);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{
      generation.current++;
      window.clearInterval(timer);
      window.removeEventListener('focus',refresh);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[path,active]);
  async function save(body:object){
    if(!active||!verified||posting.current)return;
    posting.current=true;
    const marker=++generation.current;
    setBusy(true);
    onBusy(true);
    setNotice('正在保存…');
    onTop();
    try{
      const next=await api.post<Result>(path,body);
      if(marker!==generation.current)return;
      display(next,true);
      setNotice('已保存。');
    }catch(e){if(marker===generation.current)failed(e,body);}
    finally{
      posting.current=false;
      if(marker===generation.current){
        setBusy(false);
        onBusy(false);
      }
    }
  }
  const entry=data?.entries.find(e=>e.id===selected);
  return <section className="grid min-w-0 grid-cols-1 gap-3 p-2 sm:p-5" aria-label="多研究证据分级">
    {retry?<div role="alert">{retry} <button type="button" className={button} onClick={reload}>重新核对</button></div>:
      !verified?<p role="status">正在核对同库已复核的单篇评价…</p>:null}
    {notice&&<p role="status">{notice}</p>}
    {data&&<div hidden={!verified}>
      {data.entries.length>0&&<label className="mb-3 block min-w-0">选择分级记录
        <select className={input} name="certaintyEntry" value={selected??''} disabled={busy}
          onChange={e=>{setSelected(e.target.value);setNotice('');}}>
          {data.entries.map(e=><option value={e.id} key={e.id}>{e.outcome} · {e.timepoint} · {reviewStates[e.state]}</option>)}
          <option value="">新增分级</option>
        </select>
      </label>}
      <CertaintyForm key={JSON.stringify([selected,entry?.revision,signature(data)])}
        id={id} entry={entry} candidates={data.candidates} busy={busy} onSave={save}/>
    </div>}
  </section>;
}
