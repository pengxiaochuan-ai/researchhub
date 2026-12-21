import React,{useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import {diffDesignLines} from '../../src/research-design-session.js';
import {copyPreparationVersion,preparationChanges} from '../../src/research-execution-preparation-session.js';
export default function PreparationHistory({view,busy,onRead}){
 const [from,setFrom]=useState(String(view.versions?.[1]?.versionNo??view.version)),[to,setTo]=useState(String(view.version)),[comparison,setComparison]=useState(null),[error,setError]=useState(''),[reading,setReading]=useState(false),[copyStatus,setCopyStatus]=useState(''),sequence=useRef(0),alive=useRef(true);
 useEffect(()=>()=>{alive.current=false;sequence.current++;},[]);
 function select(value,set){sequence.current++;set(value);setComparison(null);setReading(false);setCopyStatus('');setError('');}
 async function compare(){const token=++sequence.current;setReading(true);setError('');setCopyStatus('');setComparison(null);try{const[a,b]=await Promise.all([onRead(from),onRead(to)]);if(!alive.current||token!==sequence.current)return;if([a,b].some(v=>v.sourceStatus==='restricted'))throw Error('历史来源已受限，内容不交付。');setComparison({a,b,changes:preparationChanges(a.config,b.config),lines:diffDesignLines(JSON.stringify(a.config,null,2),JSON.stringify(b.config,null,2),{maxChars:131072})});}catch(e){if(alive.current&&token===sequence.current)setError(e.message);}finally{if(alive.current&&token===sequence.current)setReading(false);}}
 return <Card title="配置与核对历史（只读）" className="ep-history"><p>选择两个已保存的版本，查看配置与核对记录的文字差异。</p>
  <div className="ep-grid"><label className="ep-label" htmlFor="ep-history-from">对比起始配置版本<select id="ep-history-from" aria-label="对比起始配置版本" value={from} onChange={e=>select(e.target.value,setFrom)}>{view.versions.map(v=><option key={v.versionNo} value={v.versionNo}>v{v.versionNo} · {v.changeSummary}</option>)}</select></label><label className="ep-label" htmlFor="ep-history-to">对比目标配置版本<select id="ep-history-to" aria-label="对比目标配置版本" value={to} onChange={e=>select(e.target.value,setTo)}>{view.versions.map(v=><option key={v.versionNo} value={v.versionNo}>v{v.versionNo} · {v.changeSummary}</option>)}</select></label></div>
  <Button disabled={busy||reading} onClick={()=>void compare()} loading={reading}>查看配置版本差异</Button>{error&&<p role="alert" className="ep-error">{error}</p>}
  {comparison&&<section className="ep-history-diff"><h3>v{comparison.a.version} → v{comparison.b.version}（只读）</h3><p>目标方案基准 {comparison.b.basis?'v'+comparison.b.basis.versionNo:'尚无配置'} · 配置修订 r{comparison.b.revisionNo}；未配置的历史版本保留原状。</p><p className="ep-meta">起始意见 {comparison.a.decisions.length} 条，目标意见 {comparison.b.decisions.length} 条；历史核对不代表问题已修复。</p>
   {view.candidateMode&&(comparison.changes.length?<ul className="ep-findings">
    {comparison.changes.map(change=><li key={change.label}>
     <strong>{change.label}</strong>
     {change.from===undefined?'有调整，展开下方明细核对':<div>
      <p>v{comparison.a.version}　{change.from||'待确认'}</p>
      <p>v{comparison.b.version}　{change.to||'待确认'}</p>
     </div>}
    </li>)}
   </ul>:<p>两版执行准备配置一致。</p>)}
   <details><summary>查看配置文本差异</summary>{comparison.lines.map((line,i)=><p key={i} className={'ep-diff-'+line.kind}><strong>{({added:'新增：',removed:'删除：',same:'未变：'})[line.kind]}</strong>{line.text||'（空行）'}</p>)}</details>
   <details><summary>目标版本核对记录</summary>{comparison.b.check?<><p className="ep-meta">结果 {comparison.b.check.resultMessageId} · 原执行v{comparison.b.check.binding.executionVersionNo} · 历史只读</p>{comparison.b.check.items.map(item=><p key={item.itemId} className="ep-reading">{item.text}</p>)}</>:<p>该版本尚无可交付核对结果，不伪造历史。</p>}{comparison.b.decisions.map((d,i)=><article className="ep-historical-opinion" key={d.itemId+':'+i}><h4>{d.action==='acknowledge'?'本人已核对':'本人认为需修订'}</h4><p className="ep-reading">{d.reason}</p><p className="ep-meta">{d.accountId} · {d.at} · {d.itemId} · {d.resultMessageId}</p></article>)}</details>
   <details><summary>目标版本配置（可手动选择）</summary><pre className="ep-config-json">{JSON.stringify(comparison.b.config,null,2)}</pre></details><Button onClick={async()=>{const token=++sequence.current,target=comparison.b;setCopyStatus('正在复制对比目标配置…');const message=await copyPreparationVersion({version:target,write:text=>navigator.clipboard.writeText(text),isCurrent:()=>alive.current&&token===sequence.current});if(message)setCopyStatus(message);}}>复制对比目标配置</Button>
  </section>}<p role="status">{copyStatus}</p>
 </Card>;
}
