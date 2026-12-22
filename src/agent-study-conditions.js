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
 const eeg=visits.filter(v=>v.modalities.some(m=>m.kind==='eeg'));
 const verified=e.state==='verified';
 const simulation=!!(verified&&e.simulation||approved&&p.simulationOnly);
 const equipment=verified?[e.model,e.capture,e.mode,'登记 v'+e.version+' 有效至 '+e.validUntil].join(' · '):unknownEquipment[e.state]??'本课题脑电设备条件暂无法核实';
 const protocol=approved?'方案 v'+p.version+(active?' 已启用':' 已批准，未启用'):
  ({none:'暂无已批准方案',restricted:'无权核对方案'}[p.status]??'当前方案暂无法核实');
 const forms=approved?p.forms.map(f=>(f.kind==='scale'?'量表':'表单')+'「'+f.name+'」v'+f.version+(f.simulationOnly?'（仅演练）':'')).join('、')||'未绑定量表或表单':'暂不能确认量表及访视要求';
 const plan=visits.map(v=>[
  '访视 '+v.order+(v.required?'':'（可选）'),
  (anchors[v.anchor]??'方案锚点')+(v.day===0?'当天':(v.day<0?'前':'后')+Math.abs(v.day)+' 天'),
  [v.windowBefore&&'可提前 '+v.windowBefore+' 天',v.windowAfter&&'可延后 '+v.windowAfter+' 天'].filter(Boolean).join('、')||'仅当天',
  '必填 '+v.requiredForms+' 张',
  ...v.modes.map(mode=>modes[mode]),
  ...v.modalities.map(m=>modalities[m.kind]+(m.required?'（必采）':'（选采）')+(m.simulationOnly?'（仅演练）':''))
 ].filter(Boolean).join(' · '));
 const focus=typeof researchTopic==='string'&&researchTopic?'在“'+researchTopic+'”研究中，':'';
 const topic=!verified?'先核实脑电设备能采什么，再选择研究方向。':
  focus+(eeg.length>1?'可探索多次访视间的脑电记录变化是否与同期量表变化相关。':
   '可先研究'+e.capture+'的采集可行性，记录采集完成情况和无效原因。');
 const candidate=verified&&focus&&eeg.length<2?'若后续获批在不同访视重复采集，可进一步研究脑电变化与同期量表变化的关联。':'';
 const next=[];
 if(!verified)next.push('核对本课题的设备登记和审核结果');
 if(!approved)next.push('先核实方案及采集审批');
 else if(!eeg.length)next.push('当前方案未列脑电采集，如需新增请修订后送审');
 else if(!active)next.push('待方案启用后再按批准的访视采集');
 if(valid&&s.eligible===0||s.registered===0)next.push('本课题暂无可用入组样本，只能准备设计');
 else if(valid)next.push('分析前还需逐份核对用途授权、有效记录和质控');
 else next.push('先核实参与条件及可用记录');
 if(eeg.length>1&&verified)next.push('先确认同一受试者在相应时点有可比量表和配对脑电');
 return {topic,candidate,equipment,protocol,forms,plan,simulation,samples:registered+'，'+eligible+'。入组数不能代替可分析人数。',next:next.join('。')+'。'};
}

const legacy='尚未核实本课题的脑电设备和样本。请核对设备型号、可采集的指标和访视安排，勿在公开检索中填写内部信息。';
export function visibleAnswer(message,text){
 return message.role==='assistant'&&message.meta?.studyContext&&message.meta.sourceStatus==='snapshot'&&message.meta.provenance?.webOutput?.review?.device
  ?text.replace(legacy,''):text;
}
