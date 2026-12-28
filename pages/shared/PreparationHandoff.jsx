import {AnalysisSetup} from './AnalysisSetup.jsx';
import {pairIssues,rawNames} from '../../src/analysis-readiness.js';
import React,{useEffect,useRef,useState} from 'react';
import {Button,Card} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import PersonalCrf from './PersonalCrf.jsx';
import {applyPublishedCrf} from '../../src/crf-submission.js';
import {InstrumentSearch,InstrumentPreview,ReferenceHits} from './VisitInstruments.jsx';
import {matchesInstrument,occupiedVisits} from '../../src/visit-instruments.js';
import {CaptureModeField} from './CaptureFields.jsx';
import {formalUrl,createFormalClient} from '../../src/formal-preparation-session.js';
import {fixedSchedule,availableOutcomes,templateReference} from '../../src/preparation-handoff.js';

const toggle=(list,k)=>list.includes(k)?list.filter(v=>v!==k):[...list,k];
const path=id=>'/research-studies/'+encodeURIComponent(id);
export default function PreparationHandoff({scope,view,blocked,onLost}){
 const [targets,setTargets]=useState(null),[search,setSearch]=useState(''),[selected,setSelected]=useState(null);
 const [fixed,setFixed]=useState(null),[template,setTemplate]=useState(null),[list,setList]=useState(null),[filter,setFilter]=useState('');
 const [formSearch,setFormSearch]=useState('');
 const [rows,setRows]=useState([]),[outcomes,setOutcomes]=useState([]),[anchor,setAnchor]=useState('enrollment');
 const [busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),[error,setError]=useState(''),[unknown,setUnknown]=useState(false);
 const seq=useRef(0),running=useRef(false),status=useRef(null),client=useRef(null);
 if(!client.current)client.current=createFormalClient();
 const {studyGroupId,researchProjectId}=scope;
 const source={studyGroupId,researchProjectId,version:view.version,revisionNo:view.revisionNo};
 const visits=[...view.config.visits].sort((a,b)=>a.order-b.order);
 const [raw,setRaw]=useState({});
 const plans=visits.map(v=>({code:v.key.toUpperCase(),name:v.name,sequence:v.order,anchor,targetDayOffset:v.targetDayOffset,requirements:raw[v.key.toUpperCase()]??[]}));
 const rawPlan=plans.flatMap(v=>v.requirements.map(r=>({visitCode:v.code,...r.config})));
 const materials=template??fixed;
 const possible=materials?availableOutcomes(rows,visits,materials):[];
 const approvedOutcomes=outcomes.filter(id=>possible.some(o=>o.id===id));
 const chosen=rows.filter(r=>r.visitKeys.length);
 const missing=visits.filter(v=>!chosen.some(r=>r.visitKeys.includes(v.key)));
 const existing=targets?.existing;
 const prior=targets?.previousCrf;
 const resume=prior&&!targets.bound&&!search.trim()&&{id:prior.studyId,title:prior.studyTitle};
 const query=(offset=0)=>'/research-plan-drafts/'+view.id+'/formal-targets?'+new URLSearchParams({...source,search:search.trim(),offset});
 const request=(...args)=>client.current.request(...args);
 useEffect(()=>()=>{seq.current++;client.current.invalidate();},[]);
 useEffect(()=>{if(error||existing)status.current?.focus();},[error,existing]);
 useEffect(()=>{
  const warn=e=>{if((busy||unknown||chosen.length||rawPlan.length)&&!existing){e.preventDefault();e.returnValue='';}};
  window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
 },[busy,unknown,chosen.length,rawPlan.length,existing]);
 async function run(fn,kind='formal'){
  if(running.current||blocked)return;
  const token=++seq.current;
  running.current=true;setBusy(true);setError('');
  try{await fn();}
  catch(e){
   if(seq.current!==token)return;
   if(e.status===401||e.status===403){onLost(e.message,e.status===401);return;}
   if(e.unknown||e.code==='PREPARATION_ALREADY_TRANSFERRED'||e.code==='CRF_REVIEW_CHANGED')setUnknown(kind);
   setError(e.unknown?(kind==='crf'?'送审结果尚未确认，请先核对。':'保存结果尚未确认，请核对正式配置。'):e.message);
  }finally{if(seq.current===token){running.current=false;setBusy(false);}}
 }
 function useMaterials(data,review){
  const prefill=applyPublishedCrf(fixedSchedule(data.forms,visits,data.configuration),review,visits,data);
  setFormSearch('');setOutcomes(prefill.outcomes);setRows(prefill.rows);
 }
 async function choose(item,review){
  const data=await request(path(item.id)+'/configuration');
  if(!data.capabilities?.canConfigure||data.study.id!==item.id)throw Error('当前研究暂不可配置。');
  useMaterials(data,review);setSelected(item);setFixed(data);setTemplate(null);setList(null);setFilter('');
 }
 async function load(offset=0){
  const data=await request(query(offset));
  if(unknown&&!data.existing&&!(unknown==='crf'&&data.crf)){
   setUnknown(false);setError(unknown==='crf'?'暂未查到送审记录，请核对选择后再试。':'暂未查到已保存的配置，请核对选择后再试。');return;
  }
  if(data.bound&&data.items?.length===1)await choose(data.items[0],data.crf);
  setTargets(data);setUnknown(false);
 }
 async function submitCrf(selection){
  const body={...source,planId:view.id,selection};
  const {item}=await request(path(selected.id)+'/crf-reviews',{method:'POST',body});
  if(item?.studyId!==selected.id||item.version!==view.version||item.revisionNo!==view.revisionNo)
   throw Object.assign(Error('请核对送审结果。'),{unknown:true});
  if(item.status==='published')await choose(selected,item);
  setTargets({...targets,crf:item,bound:true});
 }
 async function templates(cursor){
  const result=await request(path(selected.id)+'/protocol-templates?'+new URLSearchParams({search:filter.trim(),limit:20,...cursor?{cursor}:{}}));
  setList(cursor?{...result,items:[...list.items,...result.items]}:result);
 }
 async function useTemplate(item){
  const data=await request(path(selected.id)+'/protocol-templates/'+item.sourceStudyId+'/'+item.sourceProtocolId);
  if(!data.canImport)throw Error(data.blockers[0]?.message||'该模板暂时不能带入。');
  setTemplate(data);useMaterials(data);setList(null);
 }
 async function save(){
  const body={...source,planId:view.id,anchor,...(rawPlan.length?{rawPlan}:{}),forms:chosen,outcomeIds:approvedOutcomes,template:templateReference(template)};
  const result=await request(path(selected.id)+'/preparation-imports',{method:'POST',body});
  if(result.existing?.studyId!==selected.id)throw Object.assign(Error('请核对正式配置。'),{unknown:true});
  setTargets(result);
 }
 function update(index,patch){setRows(old=>old.map((row,i)=>i===index?{...row,...patch}:row));}
 const canSave=!pairIssues(plans).length&&!!chosen.length&&!missing.length&&possible.some(o=>o.role==='primary'&&outcomes.includes(o.id));
 return <Card title="正式研究配置" className="ep-handoff">
  {error&&<p className="ep-error" role="alert" tabIndex={-1} ref={status}>{error}</p>}
  {existing?<div tabIndex={-1} ref={status} className="ep-notice">
   <p>{existing.studyTitle} · 正式方案 v{existing.versionNumber} 已保存</p>
   <a href={formalUrl(existing.status==='draft'?'s11':'s07',existing.studyId,existing.protocolId)}>{existing.status==='draft'?'核对配置并提交审核':'查看方案与审核状态'}</a>
  </div>:unknown?<Button primary disabled={blocked||busy} onClick={()=>run(()=>load(),unknown)}>{unknown==='crf'?'核对送审结果':'核对正式配置'}</Button>:
  <fieldset className="ep-controls" disabled={blocked||busy}>
   {!targets?<div><Button primary onClick={()=>run(()=>load())}>准备正式研究配置</Button></div>:<>
    {!selected?<section>
     <p>{targets.bound?'当前研究':'请选择同课题组中将使用此方案的研究。'}</p>
     <form className="ep-actions" onSubmit={e=>{e.preventDefault();void run(()=>load());}}>
      <label className="ep-label">查找目标研究<input type="search" value={search} onChange={e=>setSearch(e.target.value)} maxLength={100}/></label><Button type="submit">查找研究</Button>
     </form>
     {!resume&&!targets.items.length&&<p>当前列表没有可配置的研究。可先在“我的课题”准备研究，再返回此处。</p>}
     {targets.previousCrf?.status==='returned'&&<p>上次退回　{targets.previousCrf.studyTitle} · {targets.previousCrf.reason}</p>}
     {resume&&<p><Button onClick={()=>run(()=>choose(resume))}>继续配置上次研究 · {resume.title}</Button></p>}
     {targets.items.filter(item=>item.id!==resume?.id).map(item=><p key={item.id}><Button onClick={()=>run(()=>choose(item))}>{item.title}</Button></p>)}
     {targets.nextOffset!=null&&<Button onClick={()=>run(()=>load(targets.nextOffset))}>下一页研究</Button>}
    </section>:<>
     <section>
      <h3>{selected.title}</h3>
      <p>从执行准备第 {view.revisionNo} 版带入研究目的、人群、{visits.length} 次访视、采集要求及统计计划。</p>
      <details><summary>核对将共享给研究团队的配置</summary>
       {Object.entries(targets.summary).map(([k,v])=><p style={{whiteSpace:'pre-line'}} key={k}>{v}</p>)}
      </details>
      {!targets.bound&&<Button onClick={()=>{setRaw({});setSelected(null);setFixed(null);setTemplate(null);setRows([]);}}>改选目标研究</Button>}
      <label className="ep-label">访视时间起点<select value={anchor} onChange={e=>setAnchor(e.target.value)}>
       <option value="enrollment">入组</option><option value="randomization">随机分组</option><option value="first_intervention">首次干预</option><option value="intervention_start">干预开始</option>
      </select></label>
      {visits.some(v=>[v.targetDayOffset,v.windowBeforeDays,v.windowAfterDays].includes(null))&&<p>未确定的时点和窗口会留空，请在提交审核前补齐。</p>}
     </section>
     {!template&&<PersonalCrf key={selected.id} config={view.config} study={selected} review={targets.crf}
      previous={targets.previousCrf?.studyId===selected.id?targets.previousCrf:null} empty={!fixed.outcomes.some(o=>o.role==='primary'&&o.sourceType==='data_field')} blocked={blocked||busy}
      onSubmit={selection=>run(()=>submitCrf(selection),'crf')} onRefresh={()=>run(()=>load())}/>}
     {!['pending','returned'].includes(targets.crf?.status)&&<section>
      <h3>按访视分配量表和表单</h3>
      <p>{template?'已审模板 · '+template.source.title+' v'+template.source.versionNumber:'内置表单和当前研究已发布的版本'}。</p>
      <div className="ep-actions">
       <Button onClick={()=>run(()=>templates())}>从已审核方案选表</Button>
       {template&&<Button onClick={()=>{setTemplate(null);useMaterials(fixed,targets.crf);}}>使用当前研究的表单</Button>}
      </div>
      {list&&<section>
       <form className="ep-actions" onSubmit={e=>{e.preventDefault();void run(()=>templates());}}>
        <label className="ep-label">搜索已审核方案<input type="search" value={filter} maxLength={120} onChange={e=>setFilter(e.target.value)}/></label>
        <Button type="submit">搜索模板</Button><Button onClick={()=>setList(null)}>收起</Button>
       </form>
       {!list.items.length&&<p>暂无有权复用的方案。可请研究管理员核对当前研究可用的表单。</p>}
       {list.items.map(t=><p key={t.sourceProtocolId}><Button onClick={()=>run(()=>useTemplate(t))}>{t.studyTitle} · {t.title} v{t.versionNumber}</Button></p>)}
       {list.nextCursor&&<Button onClick={()=>run(()=>templates(list.nextCursor))}>查看更多模板</Button>}
      </section>}
      {!rows.length&&<p>也可从已审核方案复用现有表单。</p>}
      {!!rows.length&&<>
      <InstrumentSearch value={formSearch} onChange={setFormSearch}/>
      {formSearch.trim()&&!materials.forms.some(f=>!f.simulationOnly&&matchesInstrument(f,formSearch,materials.instrumentIndex))&&<p role="status">没有匹配的可分配版本。已选表单仍保留。</p>}
      <ReferenceHits query={formSearch} data={materials}/>
      {rows.map((row,i)=>{
       const f=materials.forms.find(x=>x.id===row.formVersionId);
       if(!row.visitKeys.length&&!matchesInstrument(f,formSearch,materials.instrumentIndex))return null;
       const occupied=occupiedVisits(f,rows,materials.forms);
       const available=visits.map(v=>v.key).filter(k=>!occupied.has(k)||row.visitKeys.includes(k));
       return <fieldset key={f.id}><legend>{f.name} · v{f.versionNumber}</legend>
        <InstrumentPreview form={f}/>
        <div className="ep-actions">
         <label className="ep-checkbox"><input type="checkbox" disabled={!available.length} checked={!!available.length&&row.visitKeys.length===available.length} onChange={e=>update(i,{visitKeys:e.target.checked?available:[]})}/>{occupied.size?'全部可选访视':'全部访视'}</label>
         {visits.map(v=><label key={v.key} className="ep-checkbox"><input type="checkbox" disabled={!available.includes(v.key)} checked={row.visitKeys.includes(v.key)} onChange={()=>update(i,{visitKeys:toggle(row.visitKeys,v.key)})}/>{v.name}{!available.includes(v.key)&&"（已选其他版本）"}</label>)}
        </div>
        {!!row.visitKeys.length&&<div className="ep-grid">
         <CaptureModeField form={f} name={f.name} config={{allowedCaptureModes:row.modes}} onChange={modes=>update(i,{modes})}/>
         <label className="ep-checkbox"><input type="checkbox" checked={row.required} onChange={e=>update(i,{required:e.target.checked})}/>所选访视必采</label>
        </div>}
       </fieldset>;
      })}
      {missing.length>0&&<p>待分配表单　{missing.map(v=>v.name).join('、')}</p>}
      <AnalysisSetup studyId={selected.id} visits={plans} onChange={next=>setRaw(Object.fromEntries(next.map(v=>[v.code,v.requirements])))}/>
      <h3>核对正式结局</h3>
      {possible.map(o=><label key={o.id} className="ep-checkbox"><input type="checkbox" checked={approvedOutcomes.includes(o.id)} onChange={()=>setOutcomes(toggle(approvedOutcomes,o.id))}/>{o.role==='primary'?'主要':'次要'}结局 · {o.name} v{o.versionNumber} · {visits.find(v=>v.key.toUpperCase()===o.timepointCode)?.name}</label>)}
      {!possible.some(o=>o.role==='primary')&&<p>需要已发布的主要结局。请核对访视、表单及结局对应字段，或更换已审核方案。</p>}
      <Button primary disabled={!canSave} onClick={()=>setConfirm(true)}>保存为正式方案草稿</Button>
      </>}
     </section>}
    </>}
   </>}
  </fieldset>}
  {busy&&<p role="status">正在核对研究与固定版本…</p>}
  {confirm&&<ConfirmDialog title="将配置保存到正式研究？" confirmLabel="确认保存" danger={false} onCancel={()=>setConfirm(false)} onConfirm={()=>{setConfirm(false);void run(save);}}>
   <p>{selected.title} 将新增一版方案草稿。{visits.length} 次访视共选用 {chosen.length} 张表单。</p>
   <ul>{visits.map(v=><li key={v.key}>{v.name} · {chosen.filter(r=>r.visitKeys.includes(v.key)).map(r=>materials.forms.find(f=>f.id===r.formVersionId).name+(r.required?'（必采）':'（选采）')).join('、')}</li>)}</ul>
   {plans.filter(v=>v.requirements.length).map(v=><p key={v.code}>{v.name} · 必采 {v.requirements.map(r=>rawNames[r.config.modality]).join('、')}{v.requirements.some(r=>r.config.pairRole)?'（配对）':''}</p>)}
   <p>该研究的授权人员可查看转入的配置。已有方案和入组记录保持原状，提交、审核和启用需另行办理。</p>
  </ConfirmDialog>}
 </Card>;
}
