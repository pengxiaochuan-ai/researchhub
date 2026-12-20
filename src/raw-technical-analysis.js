// The plan chooses a measure, never a client-supplied measurement.
export const rawVersions=Object.freeze({sapVersion:'synthetic-technical-sap-v1',variableMapVersion:'synthetic-technical-map-v1'});
export const isRawPlan=d=>d?.sourceKind==='raw_technical';
export const rawQualityVersion='raw-technical-v1';
function measure(modality,fieldKey,label,unit,scope){
 const variable=Object.freeze({key:'raw_'+modality+'_'+fieldKey,modality,fieldKey,valueType:'number',unit});
 return Object.freeze({variable,label,scope});
}
export const rawMetrics=Object.freeze([
 measure('audio','rms','语音归一化均方根','归一化幅值','起始最多 30 秒，全部声道'),
 measure('audio','peak','语音归一化峰值','归一化幅值','起始最多 30 秒，全部声道'),
 measure('eeg','rms','脑电原始幅值均方根','原始幅值','全文件，全部通道。须核对设备量纲及采集设置'),
 ...['red','green','blue'].map((field,i)=>measure('tongue',field,'舌图全图'+['红','绿','蓝'][i]+'通道均值','0–255','全图含背景，未分割舌体')),
 measure('video','gray','视频平均灰度','0–255','起始最多 32 帧，缩放为 160 × 90 灰度画面')
]);
export function rawMetric(v){
 return v&&Object.keys(v).length===5?rawMetrics.find(m=>Object.keys(m.variable).every(k=>Object.hasOwn(v,k)&&m.variable[k]===v[k])):undefined;
}
export const rawLabel=v=>rawMetric(v)?.label;
export function validRawSelection(d){
 return isRawPlan(d)&&d.visitCode==='BASELINE'&&!Object.hasOwn(d,'pairedVisitCode')&&
 d.sapVersion===rawVersions.sapVersion&&d.variableMapVersion===rawVersions.variableMapVersion&&
 Array.isArray(d.variables)&&d.variables.length===1&&!!rawMetric(d.variables[0]);
}
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function validRawCell(c,v){
 const s=c?.source;
 return !!rawMetric(v)&&c?.key===v.key&&c.unit===v.unit&&Number.isFinite(c.value)&&c.value>=0&&
  (v.modality==='eeg'||c.value<=(v.modality==='audio'?1:255))&&c.missing===null&&
  !!s&&['registrationId','fileId','auditId'].every(k=>id(s[k]))&&hash(s.sha256)&&
  s.version===rawQualityVersion&&typeof s.at==='string'&&Number.isFinite(Date.parse(s.at))&&
  !Object.hasOwn(s,'ref')&&!Object.hasOwn(s,'formVersionId');
}
