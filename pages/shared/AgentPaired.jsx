import React,{useState,useRef,useEffect} from 'react';
import {methodsUrl} from '../../src/formal-methods-session.js';
import {Button} from './Components.jsx';

const running=new Set(['queued','running','recovering','cancelling']);
const date=value=>new Date(value).toLocaleString('zh-CN');
const value=n=>Number.isFinite(n)?n:'不可估计';

function Results({record}){
 return <div>
  <p>已按基线和复查的配对值独立复算，汇总一致。{record.reviewStatus==='confirmed'?'结果已确认。':'结果尚待审核。'}</p>
  {record.results.map(r=><section key={r.key}>
   <h4>{r.fieldKey}{r.unit?'（'+r.unit+'）':''}</h4>
   <div className="review-scroll" role="region" tabIndex={0} aria-label="配对统计结果">
    <table><thead><tr><th>时点</th><th>有效</th><th>缺失</th><th>均值</th><th>样本标准差</th></tr></thead>
     <tbody>{[['基线',r.baseline],['复查',r.followup],['复查减基线',r.change]].map(([label,v])=>
      <tr key={label}><th scope="row">{label}</th><td>{v.observed}</td><td>{v.missing}</td><td>{value(v.mean)}</td><td>{value(v.sampleStdDev)}</td></tr>)}</tbody>
    </table>
   </div>
   <p>{!Number.isFinite(r.change.mean)?'没有足够的配对数据，无法估计平均变化。':
    r.change.mean===0?'平均变化为零，个体仍可能有升有降。':
    '复查较基线平均'+(r.change.mean>0?'增加':'减少')+Math.abs(r.change.mean)+(r.unit??'')+'。'} 仅描述这一批配对记录，不能推断疗效或统计显著性。</p>
  </section>)}
  <a href={methodsUrl(record.studyId,{runId:record.runId})}>查看正式结果</a>
 </div>;
}

export function AgentPaired({context,messageId}){
 const {client,sessionId,disabled}=context;
 const path='/sessions/'+sessionId+'/paired-analysis/'+messageId;
 const [options,setOptions]=useState([]),[selected,setSelected]=useState('');
 const [record,setRecord]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const epoch=useRef(0),posting=useRef(false),timer=useRef(null);
 const key='qiyan.pair.'+sessionId+'.'+messageId;
 function remember(snapshotId){
  try{sessionStorage.setItem(key,snapshotId);}catch{}
 }
 async function check(id,start=false){
  if(posting.current&&start)return;
  const ticket=++epoch.current;clearTimeout(timer.current);
  setSelected(id);setRecord(null);setBusy(true);setError('');
  posting.current=start;
  try{
   if(start)remember(id);
   const r=start?await client.post(path,{snapshotId:id,confirmed:true}):await client.get(path+'?snapshotId='+encodeURIComponent(id));
   if(epoch.current!==ticket)return;
   if(r.snapshotId!==id)throw Error('SNAPSHOT_CHANGED');
   setRecord(r);
   if(running.has(r.status))timer.current=setTimeout(()=>check(id),5500);
  }catch(e){
   if(epoch.current!==ticket)return;
   if(start&&![400,401,403,404,409,422].includes(e.status)){
    setError('提交结果待核对，正在查找原任务。');
    timer.current=setTimeout(()=>check(id),1700);
   }else if(e.status===409){
    // The remembered release is stale. Keep other choices, never switch or submit for the user.
    setOptions(items=>items.filter(item=>item.id!==id));setSelected('');
    setError('原数据或结果已变化，请核对最新放行的数据。');
   }else{
    setOptions([]);
    setError('当前无法核对该快照或任务。请重新核对，系统不会自动提交。');
   }
  }finally{if(epoch.current===ticket){setBusy(false);posting.current=false;}}
 }
 async function load(){
  clearTimeout(timer.current);
  const ticket=++epoch.current;
  setError('');setBusy(true);setRecord(null);setOptions([]);setSelected('');
  try{
   const list=await client.get(path);
   if(ticket!==epoch.current)return;
   const items=list.plans.flatMap(plan=>plan.snapshots.map(s=>({id:s.snapshotId,label:
    plan.variables.map(v=>v.fieldKey).join('、')+' · 基线至 '+plan.pairedVisitCode+' · '+date(s.createdAt)})));
   setOptions(items);
   let prev;
   try{prev=sessionStorage.getItem(key);}catch{}
   if(prev&&!items.some(x=>x.id===prev)){
    setError('原快照已无法核验，请检查计划和授权。');return;
   }
   if(prev||items.length===1)await check(prev||items[0].id);
  }catch(e){
   if(ticket===epoch.current)setError(e.status===403?'当前账号没有本研究的分析权限。':'无法核对本研究的配对计划，请稍后重新核对。');
  }finally{if(ticket===epoch.current)setBusy(false);}
 }
 useEffect(()=>{
  void load();
  function refresh(){
   if(document.hidden){++epoch.current;clearTimeout(timer.current);posting.current=false;setOptions([]);setRecord(null);}
   else void load();
  }
  document.addEventListener('visibilitychange',refresh);
  return ()=>{++epoch.current;clearTimeout(timer.current);document.removeEventListener('visibilitychange',refresh);};
 },[path,client]);
 const chosen=options.find(o=>o.id===selected);
 const needsChoice=options.length>1||(options.length===1&&!chosen);
 return <section className="review-discovery" aria-label="课题配对描述统计">
  <h3>基线与复查的配对描述统计</h3>
  <p>仅使用本合成研究已批准计划和已放行数据，逐人计算复查减基线。不会向模型发送个体记录。</p>
  {needsChoice?<label>选择待核对的已放行快照
   <select style={{maxWidth:'100%'}} disabled={busy} value={selected} onChange={event=>check(event.target.value)}>
    <option value="" disabled>请选择已放行的数据</option>
    {options.map((o,i)=><option key={o.id} value={o.id}>{i+1}. {o.label}</option>)}
   </select></label>:chosen&&<p>{chosen.label}</p>}
  {busy&&<p role="status">{posting.current?'正在提交，请稍候…':'正在核对计划和任务…'}</p>}
  {error?<p role="alert">{error} {error!=='当前账号没有本研究的分析权限。'&&<Button onClick={load} disabled={busy}>重新核对</Button>}</p>:
   !busy&&!options.length?<p>没有可用的放行快照。请在研究分析中检查配对计划、数据放行和使用权限。</p>:null}
  {record?.status==='ready'&&chosen&&<Button onClick={()=>check(selected,true)} disabled={busy||disabled}>确认按此快照计算</Button>}
  {running.has(record?.status)&&<p role="status">任务已提交，正在核对进度。离开后可在本回答查看结果。</p>}
  {record?.status==='completed'&&<Results record={record}/>}
  {record&&!running.has(record.status)&&!['completed','ready'].includes(record.status)&&<p role="alert">原任务未能完成。请到研究分析核对原因，未重复提交。</p>}
 </section>;
}
