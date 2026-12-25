const failed={
 restricted:'当前会话无法核对该研究。请从获授权的研究概览进入岐研 AI。',
 unavailable:'暂时无法核对课题条件，请稍后重新核对。'
};
const unknownEquipment={
 restricted:'无权核对课题组设备登记',
 missing:'未找到本课题的有效脑电设备登记',
 unverified:'脑电设备登记尚未核实，请核对审核状态',
 ambiguous:'有多份脑电设备登记，请先核对当前版本',
 expired:'脑电设备登记已过期，请先更新'
};
const anchors={enrollment:'入组',randomization:'随机分组',first_intervention:'首次干预',intervention_start:'干预开始',previous_visit:'上次访视',custom_event:'指定事件'};
const modes={researcher:'现场录入',patient_h5:'H5 自填'};
const modalities={eeg:'脑电',voice:'语音',tongue:'舌图',video:'视频',fnirs:'fNIRS',fmri:'fMRI',other:'其他'};
const isCount=n=>Number.isSafeInteger(n)&&n>=0;

const followups={
 external:'暂缓上一轮的跨中心验证，还需独立中心、统一判定标准和外部样本。',
 incremental:'暂缓上一轮的联合特征增益，还需同批可比记录、单模态基线和独立验证。',
 repeat:'暂缓上一轮的重复性研究，还需证候稳定、重复测量和独立评定。',
 change:'暂缓上一轮的同步变化研究，还需配对测量和独立辨证复评。'
};
function recurring(visits,forms,kind){
 return forms.find((form,i)=>form.kind===kind&&visits.filter(v=>v.formIndexes?.includes(i)).length>1);
}
function priorities({priority,proximity,equipment:e,protocol:p,visits,eeg,usable,simulation}){
 const verified=e.state==='verified',withEeg=verified&&eeg.length>0;
 const pairedScale=withEeg&&recurring(eeg,p.forms,'scale');
 const repeat=visits.length>1&&(recurring(visits,p.forms,'scale')||recurring(visits,p.forms,'form_response'));
 const label=f=>(f.kind==='scale'?'量表':'表单')+'「'+f.name+'」v'+f.version;
 const stage=simulation?'仅供演练，不启动真实采集。':usable?'仍需核对数据用途和有效记录。':'限于设计准备，暂不能判断数据可用。';
 let first,second;
 if(pairedScale){
  first='同一受试者的脑电变化与同期'+label(pairedScale)+'变化是否一致？先按访视核实有效配对。';
  second='核对未完成复测的原因，检查选择偏倚。';
 }else if(repeat){
  first=label(repeat)+'在重复安排的访视中能否获得完整配对？核对漏采和失访原因。';
  second=repeat.kind==='scale'?'核实评分规则和时点可比性后再描述个体变化。':'核实字段含义和单位后再比较观察值。';
 }else if(withEeg||verified&&!visits.length){
  first=e.capture+'的采集能否稳定完成？先设计采集完成与无效原因记录。';
  second='待同一版本量表与脑电同步复测获批后，再研究两者变化的关联。';
 }else if(visits.length){
  first='本方案的访视要求能否按时完成？核对各访视漏采项目和原因。';
  second='待同一指标获批重复采集后，再做同人前后比较。';
 }else{
  first='方案、采集方式与时点，暂不能按获批条件判断可行方向。';
  second='取得批准版本后，先检查访视完成和漏采情况。';
 }
 const deferred=proximity==='close'?'发现相近人群、方法和设计，暂缓原创新主张。先核对结局和对照，若已重复则改为独立复验。':
  proximity==='near'?'相近工作已涉及同类测量。先按人群、对照和结局收窄方向，再核对新颖性。':
  followups[priority]??'未核实对照、独立样本和分析条件，暂缓疗效或辨识效度判断。';
 return {topic:'优先核对'+first+stage,candidate:'其次，'+second+deferred};
}

export function studySummary(context,researchTopic){
 if(!context||context.error)return {error:failed[context?.error]??failed.unavailable};
 const {equipment:e,protocol:p,samples:s}=context;
 const registered=isCount(s.registered)?'已建档 '+s.registered+' 人':'建档数无权查看';
 const active=p.status==='executing';
 const approved=active||p.status==='approved';
 const valid=active&&s.status==='verified'&&isCount(s.eligible);
 const eligible=valid?'当前筛选、两类同意与入组均有效 '+s.eligible+' 人':
  s.status==='restricted'?'无权核对有效入组人数':active?'有效入组人数暂无法核实':'尚不能核对有效入组人数';
 const visits=approved?p.visits:[];
 const eeg=visits.filter(v=>v.modalities.some(m=>m.kind==='eeg'&&!m.simulationOnly));
 const verified=e.state==='verified';
 const simulation=!!(verified&&e.simulation||approved&&p.simulationOnly);
 const equipment=verified?[e.model,e.capture,e.mode,'登记 v'+e.version+' 有效至 '+e.validUntil].join(' · '):unknownEquipment[e.state]??'本课题脑电设备条件暂无法核实';
 const protocol=approved?'方案 v'+p.version+(active?' 已启用':' 已批准，未启用'):
  ({none:'暂无已批准方案',restricted:'无权核对方案'}[p.status]??'当前方案暂无法核实');
 const forms=approved?p.forms.map(f=>(f.kind==='scale'?'量表':'表单')+'「'+f.name+'」v'+f.version+(f.simulationOnly?'（仅演练）':'')).join('、')||'未绑定量表或表单':'暂不能确认量表及访视要求';
 const instrumentStatus=approved&&p.forms.length&&!p.forms.some(f=>f.kind==='scale')?'。未绑定独立量表版本':'';
 const plan=visits.map(v=>[
  '访视 '+v.order+(v.required?'':'（可选）'),
  (anchors[v.anchor]??'方案锚点')+(v.day===0?'当天':(v.day<0?'前':'后')+Math.abs(v.day)+' 天'),
  [v.windowBefore&&'可提前 '+v.windowBefore+' 天',v.windowAfter&&'可延后 '+v.windowAfter+' 天'].filter(Boolean).join('、')||'仅当天',
  '必填 '+v.requiredForms+' 张',
  ...(v.formIndexes??[]).map(i=>p.forms[i]).filter(Boolean).map(f=>'「'+f.name+'」v'+f.version),
  ...v.modes.map(mode=>modes[mode]),
  ...v.modalities.map(m=>modalities[m.kind]+(m.required?'（必采）':'（选采）')+(m.simulationOnly?'（仅演练）':''))
 ].filter(Boolean).join(' · '));
 const focus=typeof researchTopic==='string'&&researchTopic?'在“'+researchTopic+'”研究中，':'';
 const synced=approved&&recurring(eeg,p.forms,'scale');
 const topic=context.inventory?(verified?'已核实本课题脑电登记。':'本课题脑电登记尚无法确认为可用。')+(approved?'量表与表单按下方方案版本核对。':'暂不能确认已批准的量表。'):!verified?'先核实脑电设备能采什么，再选择研究方向。':
  focus+(synced?'可探索多次访视间的脑电记录变化是否与同期量表变化相关。':
   eeg.length>1?'可先核对多次访视间的脑电记录能否按同一人配对。':
   '可先研究'+e.capture+'的采集可行性，记录采集完成情况和无效原因。');
 const candidate=verified&&focus&&!synced?'若后续获批在不同访视同步复测脑电与同版量表，可进一步研究两者变化的关联。':'';
 const next=[];
 if(!verified&&(!context.priority||eeg.length))next.push('脑电方向需核对本课题的设备登记和审核结果');
 if(!approved)next.push('先核实方案及采集审批');
 else{
  if(!eeg.length)next.push('方案未列原始脑电采集，如需新增请修订后送审');
  if(!active)next.push('待方案启用后再按批准的访视采集');
 }
 if(valid&&s.eligible===0)next.push('本课题暂无可用入组样本，只能准备设计');
 else if(valid)next.push('分析前还需逐份核对用途授权、有效记录和质控');
 else next.push('先核实参与条件及可用记录');
 if(synced&&verified)next.push('先确认同一受试者在相应时点有可比量表和配对脑电');
 const ordered=context.priority?priorities({priority:context.priority,proximity:context.proximity,equipment:e,protocol:p,visits,eeg,usable:valid&&s.eligible>0,simulation}):null;
 return {topic,candidate,...ordered,equipment,protocol,forms:forms+instrumentStatus,plan,simulation,samples:registered+'，'+eligible+'。入组数不能代替可分析人数。',next:next.join('。')+'。'};
}

const legacy='尚未核实本课题的脑电设备和样本。请核对设备型号、可采集的指标和访视安排，勿在公开检索中填写内部信息。';
export function visibleAnswer(message,text){
 // A missing comparison in a selected sentence says nothing about the full
 // study. Scope this presentation without mutating the signed source text.
 const review=message.meta?.provenance?.webOutput?.review;
 if(message.role==='assistant'&&message.meta?.sourceStatus==='snapshot'&&review?.narrative&&review.frozen){
  const {items}=review.narrative;
  // Count only this selection, not the wider search's unread matches.
  if(Array.isArray(items)&&items.length&&Array.isArray(review.excludedSources)){
   const pending=items.filter(item=>item.withheld).length,excluded=review.excludedSources.length;
   const scope='本批纳入 '+items.length+' 篇，已概括 '+(items.length-pending)+' 篇'+
    (pending?'，另有 '+pending+' 篇仅保留原句待核对':'')+'。'+
    (excluded?excluded+' 条未纳入，原因见下方。':'')+'仅依据摘要选段。';
   text=text.replace(/^## 小型叙述性综述(?=\n)/,heading=>heading+'\n\n'+scope);
  }
  return text.replace(/^\*\*综合判断\*\*[^\n]*/m,line=>line
   .replace('**综合判断**','**综合判断（仅限本批选句）**')
   .replace(/部分研究(?=仅报告|未直接比较|未报告)/gu,'部分选句'));
 }
 return message.role==='assistant'&&message.meta?.studyContext&&message.meta.sourceStatus==='snapshot'&&message.meta.provenance?.webOutput?.review?.device
  ?text.replace(legacy,''):text;
}
