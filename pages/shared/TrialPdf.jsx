import React,{useEffect,useRef,useState} from 'react';
import {Button} from './Components.jsx';
import {riskLabels,summarizeRisk,resultLinks} from '../../src/trial-pdf.mjs';
import './trial-pdf.css';

function save(record){
 const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
 const link=document.createElement('a');
 link.href=url;link.download='偏倚初评-'+record.paper.pmid+'-'+Date.now()+'.json';
 link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
const targetLabels={comparison:'比较组',outcome:'结局或量表',time:'评价时点',result:'结果原句或表格位置'};
export function ResultReview({article,library,existing}){
 const [target,setTarget]=useState(existing?.target??{effect:'按随机分配',design:article.crossover?'交叉试验':''});
 const [locked,setLocked]=useState(!!existing);
 const [judgments,setJudgments]=useState(()=>Object.fromEntries((existing?.domains||[]).map(d=>[d.key,d.review])));
 const [combined,setCombined]=useState(existing?.combined||'');
 const [saved,setSaved]=useState(false);
 const [previous,setPrevious]=useState([]);
 const [notes,setNotes]=useState(()=>Object.fromEntries(article.fields.map(f=>[f.key,f.note||''])));
 const [receipt,setReceipt]=useState('');
 const complete=target.design&&Object.keys(targetLabels).every(k=>target[k]?.trim());
 const linked=resultLinks(article.candidates,target);
 const overall=locked&&target.design==='个体随机平行组'?summarizeRisk(article.domains,judgments,combined):riskLabels[0];
 const multiple=Object.values(judgments).filter(j=>j.grade===riskLabels[2]).length>1;
 const record={paper:article.paper,sha256:article.hash,source:article.basis,fields:article.fields,arms:article.arms,
  target,linked,domains:article.domains.map(d=>({...d,review:judgments[d.key]??null})),combined,overall,stage:'结果级辅助初评，待独立复核'};
 const personal=library&&locked?{
  pmid:article.paper.pmid,hash:article.hash,target,combined,
  fields:article.fields.map(({key,location})=>({key,location:location||'',note:notes[key]})),
  domains:article.domains.map(({key,location})=>({key,location:location||'',review:{grade:riskLabels[0],basis:'',reason:'',...judgments[key]}}))
 }:null;
 async function persist(){
  const ok=await library.save(personal,existing?.revision);
  setReceipt(ok?JSON.stringify(personal):'');
 }
 function update(key,changes){
  setSaved(false);setCombined('');
  setJudgments({...judgments,[key]:{...judgments[key],...changes}});
 }
 function other(){
  setPrevious([...previous,record]);setSaved(false);setLocked(false);
  setTarget({design:target.design,effect:target.effect});setJudgments({});setCombined('');
 }
 return <div className="trial-pdf">
  <strong>按具体结果评价偏倚风险</strong>
  {previous.length>0&&<p>本页另保留 {previous.length} 项初评，将一起下载。</p>}
  {!locked&&article.candidates?.length>0&&<details><summary>从结果段选择原句</summary>
   {article.candidates.map((c,i)=><div key={i}><blockquote>{c.location} · {c.quote}</blockquote>
    <Button onClick={()=>setTarget({...target,result:c.location+' · '+c.quote})}>选用此句</Button></div>)}</details>}
  <fieldset disabled={locked}>
   <label>试验设计<select value={target.design} onChange={e=>setTarget({...target,design:e.target.value})}>
    <option value="">请选择</option><option>个体随机平行组</option><option>交叉试验</option><option>整群随机</option></select></label>
   <label>效应目标<select value={target.effect} onChange={e=>setTarget({...target,effect:e.target.value})}>
    <option>按随机分配</option><option>按实际依从</option></select></label>
   {Object.entries(targetLabels).map(([k,label])=><label key={k}>{label}
    {React.createElement(k==='result'?'textarea':'input',{value:target[k]||'',maxLength:k==='result'?800:180,onChange:e=>setTarget({...target,[k]:e.target.value})})}
   </label>)}
  </fieldset>
  {linked.length>0&&<details><summary>与该结局相关的结果段（{linked.length}）</summary>
   {linked.map((c,i)=><div key={i}><blockquote>{c.location} · {c.timeFound?'命中时点文字，请核对比较组':'时点未匹配，请核实'}<br/>{c.quote}</blockquote>
    {!locked&&<Button onClick={()=>setTarget({...target,result:c.location+' · '+c.quote})}>选用此句</Button>}</div>)}</details>}
  {target.design==='交叉试验'&&<p>核对顺序、时期效应、洗脱与残留、各期失访以及是否只报告首期。</p>}
  {target.design==='整群随机'&&<p>请另行核对群组分配后招募、群组脱落与聚类校正。</p>}
  {!locked?<Button disabled={!complete} onClick={()=>setLocked(true)}>确认结果并逐项评价</Button>:<>
   <p>按此结果逐项核对。研究整体线索可能涉及其他结局，请查看原表及分析计划。</p>
   {article.domains.map(d=>{
    const j=judgments[d.key]||{};
    return <section key={d.key}><strong>{d.label}</strong>
     <p>{d.reason}</p>
     {d.location&&<blockquote>{d.location} {d.quote}</blockquote>}
     <fieldset><label>判断<select aria-label={d.label+'判断'} value={j.grade||riskLabels[0]} onChange={e=>update(d.key,{grade:e.target.value})}>
       {riskLabels.map(g=><option key={g}>{g}</option>)}</select></label>
      <label>证据页码或出处<input maxLength={250} value={j.basis||''} placeholder={d.location||'请核对原文'} onChange={e=>update(d.key,{basis:e.target.value})}/></label>
      <label>判断依据<textarea maxLength={1000} value={j.reason||''} onChange={e=>update(d.key,{reason:e.target.value})}/></label>
     </fieldset></section>;
   })}
   {multiple&&<label>若多项担忧合并后显著影响可信度，请填写升为高风险的理由<textarea maxLength={600} value={combined} onChange={e=>{setSaved(false);setCombined(e.target.value)}}/></label>}
   <p aria-live="polite">该结果的辅助初评 · {overall}{target.design!=='个体随机平行组'?'（需另用相应设计的专用评价工具）':overall===riskLabels[0]?'（请补全各项判断、出处和依据）':''}</p>
   <p>请独立复核，正式评估需使用相应设计的偏倚风险工具。</p>
   {library&&!library.denied&&<>
    <details><summary>补充全文摘记（选填）</summary>
     {article.fields.some(f=>f.quote&&!notes[f.key])&&<Button onClick={()=>setNotes(Object.fromEntries(article.fields.map(f=>[f.key,notes[f.key]||f.quote||''])))}>带入我有权保存的正文选段</Button>}
     {article.fields.map(f=><label key={f.key}>{f.label} {f.location}
      <textarea value={notes[f.key]} maxLength={650} onChange={e=>setNotes({...notes,[f.key]:e.target.value})}/></label>)}
    </details>
    <p>仅保存原件指纹、出处和你填写的内容。请确认有权保存摘记及所选原句。</p>
    <Button disabled={library.busy||receipt===JSON.stringify(personal)} onClick={persist}>{receipt===JSON.stringify(personal)?'已保存至个人知识库':existing?'更新个人初评':'保存至个人知识库'}</Button>
    {library.error&&<p>{library.error}</p>}
   </>}
   {library?.denied&&<p>{library.error}</p>}
   {!existing&&<Button onClick={other}>另评一项结果</Button>}
  </>}
  <Button onClick={()=>{save({...record,previous,at:new Date().toISOString()});setSaved(true)}}>下载核对记录</Button>
  {saved&&<span> 已请求下载，请核对浏览器下载记录。</span>}
 </div>;
}

export function TrialPdf({library,context,path,sources,version,files,setFiles}){
 const input=useRef(null),active=useRef(null);
 const [progress,setProgress]=useState(''),[errors,setErrors]=useState([]);
 useEffect(()=>()=>active.current?.abort(),[]);
 async function add(batch){
  if(!batch.length||active.current)return;
  if(batch.length>10){setErrors(['每次最多选择 10 份 PDF。']);return;}
  const controller=active.current=new AbortController();
  setErrors([]);setProgress('正在核对会话权限…');
  try{
   const {rows,version:returned}=await context.client.post(path,{localPdf:true});
   if(controller.signal.aborted)return;
   if(version!==returned||rows.length!==sources.length||!rows.every((p,i)=>p.id===sources[i].id&&sources[i].url.replace(/\/$/,'').endsWith('/'+p.pmid)))throw Error();
   const {readPaper}=await import('../../src/trial-pdf-reader.js');
   const accepted=new Set(files.map(f=>f.paper.id));
   for(const [i,file] of batch.entries()){
    if(controller.signal.aborted)return;
    setProgress('正在核对 '+(i+1)+' / '+batch.length);
    try{
     const article=await readPaper(file,rows,controller.signal);
     if(accepted.has(article.paper.id))throw Error('此文献已有原件。请先下载记录、移除旧版再替换。');
     if(controller.signal.aborted)return;
     accepted.add(article.paper.id);
     setFiles(old=>[...old,{...article,name:file.name}]);
    }catch(e){if(!controller.signal.aborted)setErrors(old=>[...old,file.name+' · '+e.message]);}
   }
  }catch(e){setErrors([e.status===403||e.status===409?'权限或来源已变化，请重新打开原会话。':'无法开始核对，请刷新页面后重试。']);}
  finally{active.current=null;setProgress('');}
 }
 return <div className="trial-pdf">
  <div className="review-actions"><input type="file" hidden ref={input} accept="application/pdf,.pdf" multiple onChange={e=>{const items=[...e.target.files];e.target.value='';add(items)}}/>
   <Button disabled={!!progress||context.disabled} onClick={()=>input.current.click()}>上传授权 PDF</Button>
   <span>每批最多 10 份。原件仅在本页解析，初评可存入个人库。</span></div>
  <div aria-live="polite">{progress||files.length>0&&('已匹配 '+files.length+' 篇授权 PDF')}</div>
  {errors.map((e,i)=><p key={i} role="alert">{e}</p>)}
  {files.map(f=><details key={f.hash} data-pdf-paper={f.paper.pmid}>
   <summary>〔{f.paper.id}〕已匹配 · {f.paper.title}</summary>
   <p>{f.name} · {f.pages} 页 · 匹配依据为{f.basis} · PMID {f.paper.pmid}</p>
   <p>请核对版次和表格，页码按 PDF 文件顺序计算。</p>
   {f.fields.map(v=><div key={v.key}><strong>{v.label}</strong>{v.location?' · '+v.location:' · 未定位'}{v.quote&&<blockquote>{v.quote}</blockquote>}</div>)}
   {f.arms.length>2&&<details><summary>查看各组干预原文</summary>{f.arms.map((v,i)=><blockquote key={i}>{v.location} · {v.quote}</blockquote>)}</details>}
   <details><summary>五项偏倚风险线索</summary>{f.domains.map(d=><div key={d.key}><strong>{d.label} · {d.assessment}</strong><p>{d.reason}</p>{d.location&&<blockquote>{d.location} · {d.quote}</blockquote>}</div>)}</details>
   <ResultReview article={f} library={library}/>
   <details><summary>移除此份 PDF</summary><p>移除会清除此文件的本页评价，请先下载需要保留的记录。</p>
    <Button disabled={!!progress} onClick={()=>setFiles(old=>old.filter(x=>x!==f))}>确认移除</Button></details>
  </details>)}
 </div>;
}
