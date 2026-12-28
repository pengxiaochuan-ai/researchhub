// Shared by the preparation editor, release checks and feature source selection.
export const rawNames = Object.freeze({tongue:'舌图',audio:'语音',eeg:'EEG'});
export const modalities = Object.keys(rawNames);
export const syntheticScope = 'synthetic-research-only';
export const syntheticUse = scope => scope===syntheticScope||scope==='本次合成研究及其固定报告授权测试';
export const analysisMessages = {
 pair_setup:'请在访视安排中填写特征参数，指定归档人和独立审批人。',
 pair_collector:'归档申请人未指定或已不具备所需权限，请重新核对采集、上传和分析权限。',
 pair_reviewer:'请指定当前可独立审批的租户管理员。',
 pair_independent:'归档申请人与特征审批人必须是不同账号。',
 pair_tongue:'请核对舌图设备、图像尺寸、校准及局部选区。',
 pair_audio:'请核对语音设备、采样率、位深、频段和有效片段。',
 pair_eeg:'请核对 EEG 设备、导联、参考、频带与采样窗口。',
 pair_parameters:'请检查特征参数和选区是否满足提取条件。',
 pair_baseline:'请在执行准备中指定唯一基线，并保留对应的表单和结局映射。',
 pair_order:'请指定一次晚于基线的复测，两次访视均须必访且不可重复。',
 pair_files:'基线与复测均须各有一份必采舌图、语音和 EEG 原件，且配对角色一致。',
 pair_scope:'此配对分析仅支持合成数据。请核对数据使用依据和目的，确认适用后选择合成研究范围。',
 pair_blinding:'当前配对分析不支持盲态研究。请按真实方案核对盲态政策。',
};
export const rawFiles = visit => (visit.requirements??[]).filter(r=>r.kind==='modality_file'&&r.config?.sourceKind==='raw');
const tagged = v => (v.requirements??[]).filter(r=>r.kind==='modality_file'&&r.config?.pairRole!=null);
export const hasPair = (visits=[]) => visits.some(v=>tagged(v).length>0);
export function pairIssues(visits=[]){
 if(!hasPair(visits))return [];
 const marked=visits.filter(v=>tagged(v).length);
 const bases=visits.filter(v=>v.code==='BASELINE');
 const start=bases[0],end=marked.find(v=>v!==start);
 const issues=[];
 if(bases.length!==1||!marked.includes(start))issues.push('pair_baseline');
 if(marked.length!==2||!start||!end||!(end.sequence>start.sequence)||
   marked.some(v=>v.required===false||v.allowRepeat===true)||
   (start.anchor&&start.anchor===end.anchor&&start.anchor!=='previous_visit'&&start.targetDayOffset!=null&&end.targetDayOffset!=null&&end.targetDayOffset<=start.targetDayOffset))
  issues.push('pair_order');
 if(marked.some(v=>tagged(v).length!==modalities.length||rawFiles(v).length!==modalities.length||
   !modalities.every(m=>rawFiles(v).some(r=>r.required===true&&r.config.modality===m&&r.config.pairRole===(v===start?'baseline':'followup')))))
  issues.push('pair_files');
 return issues;
}
export function releaseAnalysisIssues(visits,sections){
 if(!hasPair(visits))return [];
 const issues=pairIssues(visits);
 if(sections?.dataUse?.status!=='configured'||!syntheticUse(sections.dataUse.rules?.scope))issues.push('pair_scope');
 if(sections?.blinding?.status!=='not_applicable')issues.push('pair_blinding');
 return issues;
}
export function rawRequirement(modality,pairRole){
 return {kind:'modality_file',code:'RAW_'+modality.toUpperCase(),name:rawNames[modality]+'原件',required:true,
  config:{modality,sourceKind:'raw',...(pairRole?{pairRole}:{})}};
}
export function setVisitPair(visits,followup){
 return visits.map(v=>{
  const role=!followup?null:v.code==='BASELINE'?'baseline':v.code===followup?'followup':null;
  const files=rawFiles(v);
  const requirements=v.requirements.map(r=>{
   if(!files.includes(r))return r;
   const {pairRole,featureSetup,...config}=r.config;
   if(role==='baseline'&&featureSetup)config.featureSetup=featureSetup;
   return {...r,required:role?true:r.required,config:role?{...config,pairRole:role}:config};
  });
  if(role)for(const m of modalities)if(!files.some(r=>r.config.modality===m))requirements.push(rawRequirement(m,role));
  return {...v,requirements};
 });
}
export function selectBaseline(config,key){
 const used=new Set(config.visits.map(v=>v.key.toLowerCase()));
 const changes=new Map();
 for(const v of config.visits){
  if(v.key===key)changes.set(key,'baseline');
  else if(v.key.toLowerCase()==='baseline'){
   let i=v.order||1;
   while(used.has('v'+i))i++;
   changes.set(v.key,'v'+i);
  }
 }
 const rename=k=>changes.get(k)??k;
 for(const visit of config.visits)visit.key=rename(visit.key);
 for(const mapping of config.mappings)mapping.visitKeys=mapping.visitKeys.map(rename);
}

// Store the shared plan once. Missing data denotes an older protocol; a
// malformed or duplicate binding must not silently opt out of enforcement.
export function getFeatureSetup(visits=[]){
 const rows=visits.flatMap(v=>(v.requirements??[]).filter(r=>Object.hasOwn(r.config??{},'featureSetup')).map(r=>({v,r})));
 if(!rows.length)return null;
 const [{v,r}]=rows;
 return rows.length===1&&v.code==='BASELINE'&&r.kind==='modality_file'&&r.code==='RAW_TONGUE'&&r.config.pairRole==='baseline'
  ? r.config.featureSetup??{} : {};
}
export function withFeatureSetup(visits,featureSetup){
 return visits.map(v=>({...v,requirements:v.requirements.map(r=>{
  if(v.code!=='BASELINE'||r.code!=='RAW_TONGUE'||r.config?.pairRole!=='baseline')return r;
  return {...r,config:{...r.config,featureSetup}};
 })}));
}
