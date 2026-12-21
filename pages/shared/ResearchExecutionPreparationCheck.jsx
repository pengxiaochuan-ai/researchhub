import React,{useState} from 'react';
import {Button,Card} from './Components.jsx';
const messages={FORM_EMPTY:'尚无字段，请先配置并保存CRF。',REQUIRED_MISSING:'必填字段仍需有效值；未测量或不适用不能替代。',EMPTY_VALUE:'已选择填写，但内容为空。',FORM_ANSWER_INVALID_TYPE:'值类型不符合字段配置。',FORM_ANSWER_OUT_OF_RANGE:'数值超出当前配置范围。',FORM_ANSWER_INVALID_OPTION:'值不在当前选项中。'};
function findingLabel(config,path){
 const [kind,key]=path.split('.');
 if(kind==='visits')return config.visits.find(v=>v.key===key)?.name;
 if(kind==='outcomes'||kind==='mappings')return config.outcomes.find(o=>o.key===key)?.label;
 return {form:'CRF 表单',collection:'数据采集要求',statistics:'统计计划',basis:'研究方案'}[kind];
}
function target(path){const parts=path.split('.');return'ep-target-'+(parts[0]==='form'?parts.slice(0,3):parts[0]==='mappings'?parts.slice(0,3):parts.slice(0,2)).join('-');}
function locate(event,path,config={}){
 const [kind,key,part]=path.split('.');
 const index=config[kind]?.findIndex?.(row=>row.key===key);
 const focusIds={
  outcomes:'outcome-'+index+'-'+(part==='unit'?'unit':'definition'),
  visits:'visit-'+index+'-offset',
  collection:'ep-collection-instrument',
  statistics:'ep-statistics-method'
 };
 const section={outcomes:'.ep-outcomes',visits:'.ep-visits',form:'.ep-crf',mappings:'.ep-mappings',basis:'.ep-basis'}[kind];
 const node=document.getElementById(focusIds[kind])??document.getElementById(target(path))??document.querySelector(section??'.ep-basis');
 if(node){
  event.preventDefault();
  const details=node.closest('details');
  if(details)details.open=true;
  if(!node.matches('input,textarea,select'))node.tabIndex=-1;
  node.focus();
  node.scrollIntoView({block:'center',behavior:'instant'});
 }
}
export default function PreparationCheck({view,dirty,busy,preview,onPreview,onRun,onAnswersChange}){
 const [answers,setAnswers]=useState({});
 const change=(key,value)=>{setAnswers(old=>({...old,[key]:value}));onAnswersChange?.();};
 const locked=busy||dirty||view.preparationStatus!=='current'||view.sourceStatus!=='current';
 return <>
  <Card title="保存后核对" className="ep-rules"><p>以下项目仅检查已保存内容，仍需研究团队核对。{dirty?'尚未保存的修改未纳入本次检查。':''}</p>
   {view.rules?<><p className="ep-meta">{view.rules.findings.length}项待核对</p>{!view.candidateMode&&view.rules.capacityExceeded&&<p role="alert">待核对项超过AI处理容量，全部问题仍在下方；请先逐项修订。</p>}
    {!view.rules.findings.length?<p role="status">本次检查未发现配置缺项；仍需专业人员核对，不能据此启动采集。</p>:<ul className="ep-findings">{view.rules.findings.map(f=><li key={f.findingId}><strong>{findingLabel(view.config,f.targetPaths[0])} · {f.severity==='conflict'?'声明冲突':f.severity==='stale'?'基准过期':'待确认'}</strong><p>{f.message}</p><a href={'#'+target(f.targetPaths[0])} onClick={e=>locate(e,f.targetPaths[0],view.config)}>定位对应配置</a></li>)}</ul>}</>:<p>尚未保存执行准备配置；保存后可查看配置检查结果。</p>}
  </Card>
  <details open={view.candidateMode?undefined:true}><summary>试填 CRF 表单（仅限合成数据）</summary>
  <Card title="CRF合成试填（不保存答案）"  className="ep-preview"><p>仅校验已保存字段，不评分、不写入正式采集。更换配置修订或重新进入页面会清空答案；修改答案后清除旧校验结论，须重新校验。</p>{dirty&&<p role="status">请先保存或明确放弃配置修改，再试填。</p>}
   {view.config?<form noValidate onSubmit={e=>{e.preventDefault();void onPreview(answers);}}><fieldset disabled={locked} className="ep-controls"><legend className="ep-sr-only">临时合成答案</legend>
    {view.config.form.schema.fields.map(f=>{const a=answers[f.key]??{state:'missing'},error=preview?.errors?.find(e=>e.fieldKey===f.key),set=value=>change(f.key,{state:'value',value});return <fieldset key={f.key}><legend>{f.label}{f.required?'（必填）':''}</legend>
     <label className="ep-label" htmlFor={'preview-state-'+f.key}>回答状态<select id={'preview-state-'+f.key} aria-label="回答状态" value={a.state} onChange={e=>change(f.key,{state:e.target.value,...(e.target.value==='value'?{value:''}:{})})}>{[['missing','缺失'],['not_measured','未测量'],['not_applicable','不适用'],['value','填写合成值']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
     {a.state==='value'&&<label className="ep-label" htmlFor={'preview-value-'+f.key}>合成值{f.type==='boolean'?<select id={'preview-value-'+f.key} aria-label="合成值" value={a.value===''?'':String(a.value)} onChange={e=>set(e.target.value===''?'':e.target.value==='true')} aria-invalid={!!error} aria-describedby={error?'preview-error-'+f.key:undefined}><option value="">请选择</option><option value="false">否（false）</option><option value="true">是（true）</option></select>:f.type==='select'?<select id={'preview-value-'+f.key} aria-label="合成值" value={a.value} onChange={e=>set(e.target.value)} aria-invalid={!!error} aria-describedby={error?'preview-error-'+f.key:undefined}><option value="">请选择</option>{f.options.map(o=><option key={typeof o==='string'?o:o.value} value={typeof o==='string'?o:o.value}>{typeof o==='string'?o:o.label}</option>)}</select>:<input id={'preview-value-'+f.key} aria-label="合成值" type={['integer','number'].includes(f.type)?'number':'text'} step={f.type==='integer'?1:'any'} value={a.value} onChange={e=>set(e.target.value===''?'':['integer','number'].includes(f.type)?Number(e.target.value):e.target.value)} aria-invalid={!!error} aria-describedby={error?'preview-error-'+f.key:undefined}/>}</label>}
     {error&&<p className="ep-field-error" id={'preview-error-'+f.key}>{messages[error.code]??error.code}</p>}
    </fieldset>;})}<Button type="submit" disabled={locked}>校验临时合成答案</Button></fieldset></form>:<p>保存配置后可以试填；此处不接收真实受试者数据。</p>}
   {preview&&<div tabIndex={-1} role={preview.valid?'status':'alert'} className={preview.valid?'ep-notice':'ep-error'} id="ep-preview-result"><p>{preview.valid?'合成答案通过当前字段校验，答案未保存。':'合成答案未通过校验，答案未保存。'}</p>{preview.errors.map((e,i)=><p key={i}>{view.config.form.schema.fields.find(f=>f.key===e.fieldKey)?.label??'CRF'}：{messages[e.code]??e.code}</p>)}</div>}
  </Card></details>
  {!view.candidateMode&&<Card title="AI方案—访视—CRF一致性核对"><p>AI只解释配置缺项并提出澄清问题，不自动补填访视、阈值、评分或方案正文。未解释的规则仍须逐项核对，不代表全方案已审查。</p><Button disabled={locked||!view.config||!view.aiStatus?.available||view.quota?.blocked||view.rules?.capacityExceeded} aria-describedby="ep-ai-gate" onClick={()=>void onRun()}>生成一致性核对（调用AI）</Button><p id="ep-ai-gate" role="status">{dirty?'先保存或明确放弃未保存配置；不以未保存输入调用模型。':view.quota?.blocked?view.quota.message:view.aiStatus?.message}</p><p className="ep-meta">模型用量统一计入租户及账号 Token 额度，不自动重发。</p>
   {view.job&&<p role="status">核对任务：{({queued:'排队中，尚未交付',processing:'原Agent正在实际执行',completed:'执行已完成，待本人核对',failed:'失败，结果未交付'})[view.job.status]}</p>}{view.job?.status==='failed'&&<p role="alert" className="ep-error">{view.job.errorMessage??view.job.errorCode} 已产生费用保留，不自动重试。</p>}
   {view.check?<section><h3>AI核对结果（待本人核对）</h3><p className="ep-meta">执行根版本 v{view.check.binding.executionVersionNo} · 配置修订 r{view.check.binding.revisionNo} · {view.check.status==='current'?'当前有效':'已过期，只读历史，不可继续记录意见'}</p><p>本次仅使用 {view.check.coverage.selectedFragments} 个固定审核片段，不代表整库、全文或联网检索。</p>
    {view.check.items.map(item=><article key={item.itemId} className="ep-ai-item"><h4>{item.kind==='question'?'待研究者确认的问题':'检查说明'}</h4><p className="ep-reading">{item.text}</p><p className="ep-meta">规则依据：{item.findingIds.length?item.findingIds.map(id=>view.rules.findings.find(f=>f.findingId===id)?.ruleKey??'历史发现').join('、'):'无绑定规则发现；请结合资料核对'}</p>{item.targetPaths.map(path=><p key={path}><a href={'#'+target(path)} onClick={e=>locate(e,path,view.config)}>定位配置</a><span className="ep-meta"> · {path}</span></p>)}</article>)}
    <p>本次尚未解释 {view.rules.findings.filter(f=>!view.check.coverage.explainedFindingIds.includes(f.findingId)).length} 项规则发现；记录意见不代表问题修复或研究获批。</p>
    <details className="ep-ai-sources"><summary>查看本次资料来源</summary>{view.sources?.map((s,i)=><section key={s.chunkId}><h4>[{i+1}] {s.docTitle} · v{s.version}</h4><blockquote className="ep-reading">{s.quote}</blockquote><p className="ep-meta">{s.chunkId} · 内容SHA256 {s.contentHash} · 片段SHA256 {s.chunkHash}</p></section>)}</details>
   </section>:<p>当前没有可交付的新AI核对结果；阅读和刷新不会自动生成。</p>}
  </Card>}
 </>;
}
