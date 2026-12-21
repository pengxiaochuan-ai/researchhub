import React,{useState} from 'react';
import {Button} from './Components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import CrfSnapshot from './CrfSnapshot.jsx';
import {focusPreparationField} from './ExecutionCandidates.jsx';
import {crfChoices,crfSelection} from '../../src/crf-submission.js';

export default function PersonalCrf({config,study,review,previous,empty,onSubmit,onRefresh,blocked}){
 const [index,setIndex]=useState(0),[visit,setVisit]=useState(''),[confirm,setConfirm]=useState(false);
 const options=crfChoices(config),choice=options[index];
 const selection=crfSelection(choice,visit);
 const outcomeIndex=config.outcomes.findIndex(o=>o.key===choice?.outcome.key);
 const mappingIndex=config.mappings.findIndex(m=>m.fieldKey===choice?.field.key&&m.outcomeKey===choice?.outcome.key);
 const missing=!choice?['请先关联结局、采集字段和适用访视。',config.mappings.length?'mapping-0-outcome':'ep-add-mapping']:
  !choice.outcome.definition?['请补充主要结局的操作定义。','outcome-'+outcomeIndex+'-definition']:
  !choice.outcome.unit?['请补充主要结局的单位，无单位时请明确填写“无单位”。','outcome-'+outcomeIndex+'-unit']:
  choice.unitMismatch?['主要结局与采集字段的单位不一致。','mapping-'+mappingIndex+'-unit']:null;
 if(review)return <section className="ep-personal-crf" aria-label="个人 CRF">
  <h3>{review.snapshot.form.name}</h3>
  {review.status==='pending'&&<>
   <p role="status">待独立审核。请由其他审核人在“管理与治理”中核对表单。</p>
   <Button onClick={onRefresh}>查看审核结果</Button>
  </>}
  {review.status==='returned'&&<>
   <p role="status">已退回。{review.reason}</p>
   <Button onClick={()=>focusPreparationField('ep-form-name')}>修改执行准备</Button>
   <p>修改后保存新版本，再次送审。</p>
  </>}
  {review.status==='published'&&<p role="status">已发布到当前研究。已带入适用访视和主要结局，请核对采集方式。</p>}
  <details><summary>查看送审内容</summary><CrfSnapshot snapshot={review.snapshot}/></details>
 </section>;
 const proposal=<>
  {previous?.status==='returned'&&<p>上次退回原因　{previous.reason}</p>}
  <p>{config.form.name} · {config.form.schema.fields.length} 个字段</p>
  {options.length>1&&<label className="ep-label">主要结局和观测字段<select value={index} onChange={e=>{setIndex(Number(e.target.value));setVisit('');}}>
   {options.map(({outcome,field},i)=><option key={i} value={i}>{outcome.label} · {field.label}</option>)}
  </select></label>}
  {missing?<><p>{missing[0]}</p><Button onClick={()=>focusPreparationField(missing[1])}>完善执行准备</Button></>:
   <>
    <p>适用访视　{choice.visits.map(v=>v.name).join('、')}</p>
    {choice.visits.length>1?<label className="ep-label">主要结局评估访视<select value={visit} onChange={e=>setVisit(e.target.value)}>
     <option value="">请选择评估访视</option>{choice.visits.map(v=><option key={v.key} value={v.key}>{v.name}</option>)}
    </select></label>:<p>主要结局评估访视　{choice.visits[0].name}</p>}
    <p>{choice.outcome.label} · {choice.field.label}（{choice.outcome.unit}）</p>
    <Button primary={empty} disabled={!selection} onClick={()=>setConfirm(true)}>送审个人 CRF</Button>
    {confirm&&selection&&<ConfirmDialog title="确认将个人 CRF 送审？" confirmLabel="确认送审" danger={false}
      confirmDisabled={blocked} onCancel={()=>setConfirm(false)} onConfirm={()=>{setConfirm(false);onSubmit(selection);}}>
     <p>目标研究　{study.title}</p>
     <p>{config.form.name} 将交给本研究的审核人员核对。通过后发布为研究表单及主要结局，不自动计分或计算变化量。</p>
     <CrfSnapshot snapshot={{form:config.form,visits:choice.visits,outcome:{...choice.outcome,fieldKey:choice.field.key,visitKey:selection.visitKey}}}/>
    </ConfirmDialog>}
   </>}
 </>;
 return empty?<section className="ep-personal-crf" aria-label="个人 CRF"><h3>使用个人 CRF</h3>{proposal}</section>:
  <details className="ep-personal-crf"><summary>使用个人 CRF</summary>{proposal}</details>;
}
