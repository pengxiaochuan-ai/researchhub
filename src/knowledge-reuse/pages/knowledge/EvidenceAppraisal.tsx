import {useEffect, useRef, useState, type FormEvent} from 'react';
import {api, ApiError} from '../../api/client';

import {EvidenceCertainty, appraisalDomains as domains, risks, reviewStates as states, type AppraisalItem as Item} from './EvidenceCertainty';

type Entry = {state:keyof typeof states, outcomeLabel:string, items:Item[], located:number, revision:number,
  mine:boolean, canReview:boolean, canWithdraw:boolean, reviewNote?:string};
type Result = {source:{stamp:string, version:number, title:string, quote:string, label:string, url:string}, entries:Entry[]};
type Decision = 'submit'|'return'|'approve'|'withdraw';
const label = (entry:Entry)=>entry.outcomeLabel+' · '+states[entry.state];

function Assessment({entry,quote,busy,onAction}:{entry?:Entry,quote:string,busy:boolean,onAction:(data:object)=>void}) {
  const editing=!entry || (entry.mine && (entry.state==='returned'||entry.state==='withdrawn'));
  const [choices,setChoices]=useState<string[]>(entry?.items.map(i=>i.risk)??domains.map(()=>''));
  const canDecide=entry?.canReview || entry?.canWithdraw;
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const button=(event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null;
    const action=button?.value as Decision;
    if(!action || busy)return;
    const common={action,revision:entry?.revision??0,outcomeLabel:entry?.outcomeLabel??String(data.get('outcomeLabel')).trim()};
    if(action==='submit'){
      const items=domains.map(([domain],i)=>({domain,risk:data.get('risk-'+i),
        reason:String(data.get('reason-'+i)).trim(),quote:String(data.get('quote-'+i)??'').trim()}));
      onAction({...common,items});
    }else onAction({...common,reviewNote:String(data.get('reviewNote')).trim()});
  }
  return <form className="min-w-0" onSubmit={submit}>
    <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-3">
      {entry?<div className="break-words rounded-lg bg-ink-50 p-2 sm:p-3">
        <strong>{label(entry)}</strong>
        <p>摘录材料{entry.located===0?'不足':entry.located===5?'五方面均有定位':'部分可用'} · {entry.located}/5 项有明确引文</p>
        {entry.reviewNote&&<p>复核意见　{entry.reviewNote}</p>}
      </div>:<label>评价结局
        <input className="input mt-1 w-full min-w-0 max-w-full" required minLength={2} maxLength={100} name="outcomeLabel" placeholder="填写拟评价的结局及适用时点"/>
      </label>}
      {domains.map(([domain,title,hint],i)=>{
        const item=entry?.items[i];
        const cited=item&&item.risk!=='unknown'?quote.slice(item.start,item.end):'';
        return <div key={domain} className="grid min-w-0 grid-cols-1 gap-2 border-t border-ink-200 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{title}</h3>
            {editing?<select name={'risk-'+i} aria-label={title+'判断'} required className="input min-w-0 max-w-full"
              value={choices[i]} onChange={e=>setChoices(choices.map((v,j)=>i===j?e.target.value:v))}>
              <option value="" disabled>选择判断</option>
              {Object.entries(risks).map(([key,v])=><option value={key} key={key}>{v}</option>)}
            </select>:item&&<strong>{risks[item.risk]}</strong>}
          </div>
          {editing?<><p className="text-sm text-ink-600">{hint}</p>
            {choices[i]&&choices[i]!=='unknown'&&<label>依据原句
              <textarea name={'quote-'+i} aria-label={title+'原句'} className="input mt-1 w-full min-w-0 max-w-full" required minLength={4} maxLength={500}
                defaultValue={cited} placeholder="从上方摘录复制连续原文"/>
            </label>}
            <label>理由<textarea name={'reason-'+i} aria-label={title+'理由'} className="input mt-1 w-full min-w-0 max-w-full" rows={2}
              required minLength={4} maxLength={400} defaultValue={item?.reason}
              placeholder={choices[i]==='unknown'?'注明这段摘录未交代的内容':'说明判断依据，不填写个人信息'}/></label>
          </>:<>{cited&&<blockquote className="break-words border-l-2 border-ink-200 pl-3">{cited}</blockquote>}
            <p className="break-words">{item?.reason}</p></>}
        </div>;
      })}
      {canDecide&&<label>复核意见
        <textarea className="input mt-1 w-full min-w-0 max-w-full" name="reviewNote" minLength={4} maxLength={400} required placeholder="说明核对结果或需修订之处"/>
      </label>}
      <div className="flex flex-wrap justify-end gap-2">
        {editing&&<button className="btn-primary max-w-full whitespace-normal" value="submit">提交独立复核</button>}
        {entry?.canReview&&<><button className="btn-outline max-w-full whitespace-normal" value="return">退回修改</button>
          <button className="btn-primary max-w-full whitespace-normal" value="approve">复核通过</button></>}
        {entry?.canWithdraw&&<button className="btn-outline max-w-full whitespace-normal" value="withdraw">撤销复核</button>}
      </div>
    </fieldset>
  </form>;
}

function ReviewDialog({id,onClose}:{id:string,onClose:()=>void}) {
  const modal=useRef<HTMLDialogElement>(null);
  const [multi,setMulti]=useState(false);
  const [grading,setGrading]=useState(false);
  const [result,setResult]=useState<Result|null>(null);
  const [selected,setSelected]=useState<string|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const generation=useRef(0);
  const posting=useRef(false);
  const path='/research-plan-drafts/evidence-appraisal/'+id;
  function reset(error:unknown) {
    setResult(null);
    setMessage(error instanceof ApiError?error.message:'暂时无法核对原文，请重新打开。');
  }
  useEffect(()=>{
    const dialog=modal.current!;
    dialog.showModal();
    const reload=async()=>{
      if(document.hidden||posting.current)return;
      const marker=++generation.current;
      try{
        const view=await api.get<Result>(path);
        if(marker!==generation.current)return;
        setResult(view);
        setSelected(current=>current===''||view.entries.some(e=>e.outcomeLabel===current)?current:
          (view.entries.find(e=>e.canReview)??view.entries[0])?.outcomeLabel??'');
      }catch(e){if(marker===generation.current)reset(e);}
    };
    void reload();
    window.addEventListener('focus',reload);
    document.addEventListener('visibilitychange',reload);
    const timer=window.setInterval(reload,30000);
    return ()=>{
      generation.current++;
      window.clearInterval(timer);
      window.removeEventListener('focus',reload);
      document.removeEventListener('visibilitychange',reload);
      dialog.close();
    };
  },[path]);
  async function decide(body:object) {
    if(posting.current||!result)return;
    posting.current=true;
    const marker=++generation.current;
    setBusy(true);
    setMessage('正在保存…');
    try{
      const updated=await api.post<Result>(path,{...body,stamp:result.source.stamp});
      if(marker!==generation.current)return;
      setResult(updated);
      setSelected((body as {outcomeLabel:string}).outcomeLabel);
      setMessage('已保存。');
      modal.current?.scrollTo(0,0);
    }catch(e){
      if(marker!==generation.current)return;
      if(e instanceof ApiError&&[401,403,404,409].includes(e.status))reset(e);
      else setMessage(e instanceof ApiError&&e.status===400?e.message:'暂时无法确认结果。可重试原操作，不会重复保存。');
    }finally{
      posting.current=false;
      if(marker===generation.current)setBusy(false);
    }
  }
  const entry=result?.entries.find(e=>e.outcomeLabel===selected);
  const locked=busy||grading;
  function switchView(next:boolean){
    if(locked||multi===next)return;
    setMulti(next);
    modal.current?.scrollTo(0,0);
  }
  return <dialog ref={modal} aria-label="证据质量评价" onCancel={e=>{e.preventDefault();if(!locked)onClose();}}
    className="m-auto max-h-[90vh] w-[94vw] max-w-2xl overflow-y-auto rounded-xl bg-white p-0 text-base leading-6 text-ink-900 shadow-xl backdrop:bg-ink-900/40">
    <header className="sticky top-0 z-10 border-b border-ink-200 bg-white px-2 py-3 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">证据质量评价</h2>
        <button type="button" className="btn-outline shrink-0" onClick={onClose} disabled={locked}>关闭</button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="选择评价方式">
        <button type="button" className={multi?'btn-outline':'btn-primary'} aria-pressed={!multi} disabled={locked} onClick={()=>switchView(false)}>单篇评价</button>
        <button type="button" className={multi?'btn-primary':'btn-outline'} aria-pressed={multi} disabled={locked} onClick={()=>switchView(true)}>多研究分级</button>
      </div>
      {!multi&&message&&<p role="status" className="mt-1 text-sm text-ink-700">{message}</p>}
    </header>
    <div hidden={!multi}>
      <EvidenceCertainty id={id} active={multi} onBusy={setGrading} onTop={()=>modal.current?.scrollTo(0,0)}/>
    </div>
    <div hidden={multi}>
    {result?<div className="grid min-w-0 grid-cols-1 gap-4 p-2 sm:p-5">
      <section className="grid min-w-0 grid-cols-1 gap-2 break-words">
        <strong>{result.source.title}</strong>
        <a className="break-all text-brand-700 underline" href={result.source.url} target="_blank" rel="noreferrer">{result.source.label}</a>
        <p className="text-sm text-ink-600">已审核摘要摘录 · 第 1 段 · 版本 {result.source.version}</p>
        <blockquote className="rounded-lg bg-ink-50 p-2 sm:p-3">{result.source.quote}</blockquote>
        <p className="text-sm text-ink-600">逐结局核对本段。未报告的内容选“无法判断”。材料分级仅反映摘录覆盖范围，不能代替全文评价或 GRADE 分级。</p>
      </section>
      {result.entries.length>0&&<label>选择结局
        <select className="input mt-1 w-full min-w-0 max-w-full" value={selected??''} disabled={busy} onChange={e=>{setSelected(e.target.value);setMessage('');}}>
          {result.entries.map(item=><option key={item.outcomeLabel} value={item.outcomeLabel}>{label(item)}</option>)}
          <option value="">评价其他结局</option>
        </select>
      </label>}
      <Assessment key={JSON.stringify([result.source.stamp,selected,entry?.revision])} entry={entry} quote={result.source.quote} busy={busy} onAction={decide}/>
    </div>:!message&&<p className="p-5" role="status">正在核对已审核摘录…</p>}
    </div>
  </dialog>;
}

export function EvidenceAppraisal({id,disabled}:{id:string,disabled:boolean}){
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="btn-outline px-2 py-1 text-xs" disabled={disabled} onClick={()=>setOpen(true)}>评价证据</button>
    {open&&<ReviewDialog id={id} onClose={()=>setOpen(false)}/>}
  </>;
}
