// The server owns approved parameters, receipts and differences. This module
// only collects a proposal and validates the shape of a current server view.
export const features={
 tongue:{name:'舌图',metric:'选区红色通道均值',operator:'region-red-mean-v1',unit:'0–255'},
 audio:{name:'语音',metric:'稳态有声片段基频',operator:'steady-voice-period-v1',unit:'Hz'},
 eeg:{name:'脑电',metric:'频带功率',operator:'band-power-v1',unit:'µV²'}
};
export const kinds=Object.keys(features);
export const stateLabels={
 submitted:'待独立审批',approved:'已批准，待提取',extracted:'已提取，待放行',released:'已放行，待配对',
 paired:'已配对',rejected:'已退回',revoked:'已撤销',stale:'依据已变化，请重新提交'
};
export const actionLabels={
 submit:'提交特征计划',approve:'批准计划',reject:'退回计划',extract:'提取特征',release:'放行结果',pair:'计算配对',revoke:'撤销批准'
};
export const reasonActions=['submit','approve','reject','release','revoke'];
const allowed={
 submitted:['approve','reject'],approved:['extract','revoke'],extracted:['release','reject'],stale:['reject','revoke'],
 released:['pair','revoke'],paired:['revoke']
};
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(v);
const label=v=>typeof v==='string'&&!!v.trim();
const version=v=>Number.isSafeInteger(v)&&v>0;
export const isNumber=v=>typeof v==='number'&&Number.isFinite(v);
const unique=a=>new Set(a).size===a.length;
const listOf=(a,check)=>Array.isArray(a)&&a.every(check);
export const pairLabels={paired:'有效',measured:'已测',missing_visit:'缺访',missing_file:'缺原件',failed:'提取失败',incomparable:'条件不可比'};
export const issueLabels={
 acquisition_changed:'实测采集条件不符',quality_alert:'技术质控有异常',unsupported_format:'原件格式不支持',
 invalid_conditions:'采集条件不符',invalid_region:'选区不合格',invalid_window:'片段不合格',
 non_finite:'存在无效采样',saturated:'音频削波',constant_signal:'信号恒定',out_of_range:'超出计算范围',
 unresolved_period:'无法确认稳定周期'
};

export function featureActions(plan){
 return (allowed[plan.status]??[]).filter(action=>plan.actions.includes(action)&&
  (['extract','pair'].includes(action)?plan.own:!plan.own));
}

export function calibrationVariables(){
 const protocolId='calibration-v1';
 return {
  tongue:{conditions:{protocolId,deviceId:'swatch',width:128,height:128,colorSpace:'sRGB',calibrationId:'sRGB-v1',regionRule:'manual-rect'},selection:{x:24,y:32,width:40,height:48}},
  audio:{conditions:{protocolId,deviceId:'tone',sampleRateHz:16000,samples:1600,segmentRule:'steady-voice',inputUnit:'FS',lowHz:100,highHz:400,taskId:'sustained-vowel',pcmBits:16,maxRelativeDifference:0.1},selection:{start:0}},
  eeg:{conditions:{protocolId,deviceId:'sine',sampleRateHz:256,samples:256,segmentRule:'resting',inputUnit:'µV',lowHz:8,highHz:12,leadId:'Cz',referenceId:'M1',stateId:'rest',preprocessingId:'unfiltered'},selection:{start:0}}
 };
}
export const fieldNames={
 protocolId:'采集协议',deviceId:'设备标识',width:'图像宽度（像素）',height:'图像高度（像素）',calibrationId:'颜色校准版本',regionRule:'选区规则',
 x:'起始列（从 0 开始）',y:'起始行（从 0 开始）',sampleRateHz:'采样率（Hz）',samples:'片段采样点数',segmentRule:'片段规则',
 lowHz:'频率下限（Hz）',highHz:'频率上限（Hz，不含）',taskId:'录音任务',pcmBits:'采样位深',maxRelativeDifference:'相对差异上限（0 至 1 之间）',
 leadId:'导联',referenceId:'参考电极',stateId:'采集状态',preprocessingId:'预处理版本',start:'起始采样点（从 0 开始）'
};
const fixed={tongue:{colorSpace:'sRGB'},audio:{inputUnit:'FS'},eeg:{inputUnit:'µV'}};
export function blankVariables(){
 return Object.fromEntries(kinds.map(k=>[k,{conditions:{...fixed[k]},selection:{}}]));
}

export function featureFields(kind){
 const template=calibrationVariables()[kind];
 return ['conditions','selection'].flatMap(part=>Object.entries(template[part])
  .filter(([key])=>Object.hasOwn(fieldNames,key))
  .map(([key,v])=>({
   part,key,numeric:typeof v==='number',
   name:part==='selection'&&['width','height'].includes(key)?(key==='width'?'选区宽度':'选区高度')+'（像素）':fieldNames[key]
  })));
}
const precision=new Set(['maxRelativeDifference','lowHz','highHz']);
const fieldId=(kind,part,key)=>[kind,part,key].join('-');
export function checkProposal({visits,subjectIds,variables},view){
 const [start,end]=visits.map(code=>view.visits.findIndex(v=>v.code===code));
 if(start<0||!(end>start))return {field:'visits',message:'请按先后选择两次不同访视。'};
 if(!subjectIds.length||subjectIds.length>24||!unique(subjectIds)||!subjectIds.every(id=>view.subjects.some(s=>s.id===id)))
  return {field:'subjects',message:'请选择 1 至 24 名当前可用的受试者。'};
 return checkParameters(variables);
}
export function checkParameters(variables){
 for(const kind of kinds){
  const {conditions:c,selection:s}=variables[kind],name=features[kind].name;
  const issue=(part,key,message)=>({field:fieldId(kind,part,key),message:name+' · '+message});
  for(const {part,key,numeric,name} of featureFields(kind)){
   const value=variables[kind][part][key];
   const allowZero=part==='selection'&&['start','x','y'].includes(key);
   if(numeric?(!isNumber(value)||!precision.has(key)&&!Number.isSafeInteger(value)||(allowZero?value<0:value<=0)):!id(value)||value.length>96)
    return issue(part,key,'请核对'+name+(numeric?'。':'，仅可使用字母、数字、短横线和下划线。'));
  }
  if(kind==='tongue'){
   if(c.width*c.height>16_000_000)return issue('conditions','width','图像不能超过 1600 万像素。');
   if(s.x+s.width>c.width||s.y+s.height>c.height||s.width*s.height>=c.width*c.height)
    return issue('selection','x','请在图像内圈定局部矩形，不可使用整张图。');
  }else{
   if(c.sampleRateHz>1_000_000)return issue('conditions','sampleRateHz','采样率不能超过 100 万 Hz。');
   if(c.samples>1_000_000||!Number.isSafeInteger(s.start+c.samples))
    return issue('conditions','samples','请核对起点与片段长度，最多 100 万个采样点。');
   if(c.lowHz>=c.highHz||c.highHz>c.sampleRateHz/2)
    return issue('conditions','highHz','上限须高于下限，且不能超过采样率的一半。');
   if(kind==='audio'&&c.maxRelativeDifference>=1)
    return issue('conditions','maxRelativeDifference','相对差异上限应小于 1。');
   if(kind==='audio'){
    const first=Math.floor(c.sampleRateHz/c.highHz)+1,last=Math.floor(c.sampleRateHz/c.lowHz);
    if(first>last||c.samples<=2*last||!([16,24].includes(c.pcmBits)))
     return issue('conditions','samples','请核对位深与录音片段，需覆盖两个以上有效周期。');
    if((last-first+3)*c.samples>8_000_000)
     return issue('conditions','samples','计算范围过大，请缩短片段或缩小分析频段。');
   }
   if(kind==='eeg'&&![c.lowHz,c.highHz].every(n=>Number.isInteger(n*c.samples/c.sampleRateHz)))
    return issue('conditions','samples','请调整片段长度或频率边界，使上下限落在整频点。');
   if(kind==='eeg'&&(c.highHz*c.samples/c.sampleRateHz-c.lowHz*c.samples/c.sampleRateHz)*c.samples>8_000_000)
    return issue('conditions','samples','计算范围过大，请缩短片段或缩小分析频段。');
  }
 }
 return null;
}

function validProjection(v,d){
 if(!v||v.schema!=='feature-pair-check-v1'||!Array.isArray(v.visits)||v.visits.length!==2||
    !d.visits.every((code,i)=>v.visits[i]===code)||!Array.isArray(v.results)||v.results.length!==d.subjectIds.length)return false;
 const rows=v.results;
 if(!rows.every((r,i)=>r?.row===i+1&&kinds.every(k=>{
  const cell=r[k];
  return cell&&Object.hasOwn(pairLabels,cell.status)&&cell.status!=='measured'&&(cell.status==='paired'?
   [cell.baseline,cell.followUp,cell.difference].every(isNumber)&&cell.followUp-cell.baseline===cell.difference:
   !Object.hasOwn(cell,'difference')&&[cell.baseline,cell.followUp].every(v=>v&&Object.hasOwn(pairLabels,v.status)&&!Object.hasOwn(v,'value')));
 })))return false;
 return v.complete===rows.filter(r=>kinds.every(k=>r[k].status==='paired')).length&&kinds.every(k=>{
  const c=v.counts?.[k],f=v.variables?.[k];
  return f?.operator===features[k].operator&&f.unit===features[k].unit&&c?.total===rows.length&&
   Object.keys(pairLabels).filter(key=>key!=='measured').every(key=>c[key]===rows.filter(r=>r[k].status===key).length);
 });
}
function validPlan(p){
 const d=p?.definition;
 if(!id(p?.id)||!version(p.version)||!Object.hasOwn(stateLabels,p.status)||typeof p.own!=='boolean'||!label(p.reason)||
    !listOf(p.actions,k=>Object.hasOwn(actionLabels,k))||!listOf(d?.subjectIds,id)||!unique(d.subjectIds)||!d.subjectIds.length||
    !listOf(d.visits,label)||d.visits.length!==2||!unique(d.visits))return false;
 if(p.subjectCodes!==undefined&&(!listOf(p.subjectCodes,label)||!unique(p.subjectCodes)||p.subjectCodes.length!==d.subjectIds.length))return false;
 if(!kinds.every(k=>!!d.variables?.[k]?.selection&&!!d.variables[k].conditions&&
  featureFields(k).every(({key,part,numeric})=>(numeric?isNumber:label)(d.variables[k][part][key]))))return false;
 if(!listOf(p.inventory,i=>version(i?.row)&&i.row<=d.subjectIds.length&&d.visits.includes(i.code)&&
    kinds.includes(i.modality)&&id(i.registrationId)&&typeof i.sha256==='string'&&/^[a-f0-9]{64}$/.test(i.sha256)&&
    (!i.receipt||i.receipt.state==='measured'&&isNumber(i.receipt.value)&&i.receipt.unit===features[i.modality].unit||
     ['failed','incomparable'].includes(i.receipt.state)&&!Object.hasOwn(i.receipt,'value'))))return false;
 if(p.decisions&&!listOf(p.decisions,d=>Object.hasOwn(actionLabels,d?.action)&&typeof d.reason==='string'))return false;
 return p.status==='paired'&&p.own?validProjection(p.projection,d):p.projection==null;
}

export function validFeatureView(v,scope){
 return !!v&&v.studyId===scope.studyId&&v.accountId===scope.accountId&&typeof v.canSubmit==='boolean'&&
  (id(v.protocolVersionId)||!v.canSubmit&&v.protocolVersionId==null)&&
  listOf(v.visits,t=>label(t?.code)&&label(t.name))&&unique(v.visits.map(t=>t.code))&&
  listOf(v.subjects,s=>id(s?.id)&&label(s.code))&&unique(v.subjects.map(s=>s.id))&&
  listOf(v.plans,validPlan)&&unique(v.plans.map(p=>p.id));
}
export const featurePath=(studyId,requestKey)=>'/research-studies/'+studyId+'/analysis/feature-pairs'+
 (requestKey?'?'+new URLSearchParams({requestKey}):'');
export function validFeatureMarker(m,scope){
 return !!m&&Object.keys(m).length===6&&m.accountId===scope.accountId&&m.studyId===scope.studyId&&
  id(m.requestKey)&&Object.hasOwn(actionLabels,m.action)&&
  (m.action==='submit'?m.planId===null&&m.version===null:id(m.planId)&&version(m.version));
}
export function confirmsFeatureAction(view,m){
 const r=view?.receipt;
 return r?.requestKey===m.requestKey&&r.action===m.action&&id(r.planId)&&version(r.version)&&
  (m.action==='submit'||r.planId===m.planId&&r.version>m.version)&&
  view.plans.some(p=>p.id===r.planId&&p.version>=r.version);
}
