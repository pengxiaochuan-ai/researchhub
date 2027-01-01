import {TrialLibrary,useTrialLibrary} from './TrialLibrary.jsx';
import {TrialPdf,ResultReview} from './TrialPdf.jsx';
import React,{useState} from 'react';
import {Button} from './Components.jsx';

const statuses={manuscript:'已核对作者稿',fulltext:'已核对开放全文',abstract:'仅摘要',metadata:'仅题录',unverified:'题录未匹配',unavailable:'全文暂未读到'};
function Passage({item}){
 if(!item.quote&&item.location)return <span> · {item.location}</span>;
 return item.quote?<details><summary>{item.location} · 查看原句</summary><blockquote>{item.quote}</blockquote></details>:null;
}
function Registration({record}){
 const control=record.field==='comparator';
 return <div><strong>{control?'注册方案中的对照':'注册记录中的主要结局'}</strong>
  <p>{record.translation} {control?'登记页关联了本篇 DOI，实际执行仍需核对结果全文。':'请与实际报告指标逐项比较，核对结局变更原因及选择性报告风险。'}</p>
  <a href={record.url} target="_blank" rel="noreferrer">{record.registry} · {record.identifier}</a>
  {record.protocolDoi&&<>　<a href={'https://doi.org/'+record.protocolDoi} target="_blank" rel="noreferrer">研究方案</a></>}
  <Passage item={{...record,location:record.location+' · 核对日期 '+record.checked}}/>
 </div>;
}
function Article({row,source,local}){
 const full=['fulltext','manuscript'].includes(row.status);
 return <details>
  <summary>〔{row.id}〕{local?'本页已补 PDF · 公开来源'+statuses[row.status]:statuses[row.status]}{row.archiveSource?' · '+row.archiveSource:''} {row.registration?' · 有注册补充':''} · {source.title}</summary>
  <p><a href={source.url} target="_blank" rel="noreferrer">核对摘要</a>
   {row.pmcid&&<>　<a href={'https://pmc.ncbi.nlm.nih.gov/articles/'+row.pmcid+'/'} target="_blank" rel="noreferrer">查看原文</a> {row.license}</>}</p>
  {full?<><strong>{row.status==='manuscript'?'作者稿原文位置':'正文证据选段'}</strong> · 每项至多展示一处，其他结局请核对原文。{row.fields.map(f=><div key={f.key}>{f.label} {f.location?<Passage item={f}/>: '· 未定位，请核对原文'}</div>)}</>
    :<p>{row.status==='unverified'?'未能确认同一文献，未引用外部段落。':local?'正文和结果评价见上方同编号的 PDF。':'本次未取得可核对的开放正文。'}</p>}
  {row.registration&&<Registration record={row.registration}/>}
  {row.reported?.length>0&&<div><strong>摘要结果中报告的指标</strong> · 不能据此认定预设主要结局
   {row.reported.map((s,i)=><blockquote key={i}>{s.quote}</blockquote>)}</div>}
  {row.domains?.length>0&&<><strong>{full?'偏倚风险初评':'摘要线索 · 无法完成全文评价'}</strong>
   {row.domains.map(d=><div key={d.key}><p><b>{d.label}</b> · {d.assessment}　{d.reason}</p><Passage item={d}/></div>)}</>}
  {full&&<ResultReview article={{...row,paper:source,basis:row.status==='manuscript'?'PMC 作者稿':'公开正文',crossover:/cross[- ]?over|交叉试验/i.test(source.title)}}/>}
 </details>;
}
export function TrialAppraisal({context,message}){
 const {webOutput:out,webEvidence}=message.meta.provenance;
 const sources=out.review.rows.filter(r=>r.profile||out.review.frozen&&webEvidence.sources.some(s=>s.id===r.id&&s.pmid)).map(r=>webEvidence.sources.find(s=>s.id===r.id));
 if(!sources.length||!sources.every(s=>/^https:\/\/(?:europepmc\.org\/article\/MED\/|pubmed\.ncbi\.nlm\.nih\.gov\/)\d+\/?$/.test(s?.url)))return null;
 return <VerifiedAppraisal {...{context,message,out,sources}}/>;
}
function VerifiedAppraisal({context,message,out,sources}){
 const [files,setFiles]=useState([]);
 const [busy,setBusy]=useState(false),[data,setData]=useState(null),[error,setError]=useState('');
 const path='/sessions/'+context.sessionId+'/trial-fulltext/'+message.id+'/'+out.version;
 const library=useTrialLibrary(context.client,path,out.version,sources);
 if(out.review.frozen)return <div className="review-discovery"><TrialLibrary library={library}/></div>;
 async function load(){
  if(busy)return;
  setBusy(true);setError('');
  try{
   const result=await context.client.post(path,{allowPublicSearch:true});
   if(result.rows?.length!==sources.length||!result.rows.every((r,i)=>r.id===sources[i].id&&sources[i].url.replace(/\/$/,'').endsWith('/'+r.pmid)))throw Error();
   setData(result);
  }catch(e){
   if([403,409,401].includes(e.status)){setFiles([]);setData(null);}
   setError([403,409].includes(e.status)?'权限或来源已变化，请重新打开原会话。':'未能核对公开文献。原回答已保留，可重试。');
  }finally{setBusy(false);}
 }
 const localIds=new Set(files.map(f=>f.paper.pmid));
 const extra=data?.rows.filter(r=>localIds.has(r.pmid)&&!['fulltext','manuscript'].includes(r.status)).length;
 const manuscripts=data?.rows.filter(r=>r.status==='manuscript').length;
 const full=data?.rows.filter(r=>r.status==='fulltext').length;
 return <div className="review-discovery" aria-label="公开全文与偏倚风险">
  {(!data||data.rows.some(r=>['unavailable','unverified'].includes(r.status)))&&
   <div className="review-actions"><Button onClick={load} disabled={busy||context.disabled}>{busy?'正在核对公开文献…':error||data?'重试全文核对':'核对公开全文与偏倚风险'}</Button>
    <span>向 Europe PMC 和 NCBI 查询公开文献编号，不消耗模型额度。</span></div>}
  <TrialLibrary library={library} renderEditor={r=><ResultReview article={{...r,paper:r}} library={library} existing={r}/>}/>
  <TrialPdf library={library} context={context} path={path} sources={sources} version={out.version} files={files} setFiles={setFiles}/>
  {error&&<p role="alert">{error}</p>}
  {data&&<><p role="status">已核对 {full} 篇开放全文{manuscripts>0?'、'+manuscripts+' 篇作者稿':''}{extra>0&&<>，另补 {extra} 篇授权 PDF</>}。共 {full+manuscripts+extra} / {data.rows.length} 篇有正文。请结合具体结局、时点与预先分析计划复核，初评不代表正式偏倚等级。</p>
   {data.rows.map((r,i)=><Article key={r.id} row={r} local={localIds.has(r.pmid)} source={sources[i]}/>)}</>}
 </div>;
}
