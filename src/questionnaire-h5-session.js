import {schemaFields} from './formal-capture-session.js';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v),exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
export function readH5Token(path,search='',hash=''){
 const match=path==='/pages/h5-questionnaire/'? /^#invite=([A-Za-z0-9_-]{43})$/.exec(hash)
  :!hash&&/^\/h5\/questionnaire\/([A-Za-z0-9_-]{32,160})$/.exec(path);
 if(!match||search)throw Error('邀请链接无效，请联系研究团队获取完整链接。');
 return match[1];
}
export function validH5Session(v,assignmentId){return !!v&&id(v.assignmentId)&&(!assignmentId||v.assignmentId===assignmentId)&&Number.isSafeInteger(v.version)&&v.version>=0&&Number.isFinite(Date.parse(v.expiresAt))&&['draft','submitted'].includes(v.status)&&!!schemaFields(v.schema)&&v.answers&&typeof v.answers==='object'&&!Array.isArray(v.answers);}
export function validH5Marker(v,assignmentId){return exact(v,['assignmentId','action','requestKey'])&&v.assignmentId===assignmentId&&id(v.assignmentId)&&id(v.requestKey)&&['draft','submit'].includes(v.action);}
export function validH5Receipt(v,p){return v?.assignmentId===p.assignmentId&&Number.isSafeInteger(v.version)&&v.version>=0&&['draft','submitted'].includes(v.status)&&(!v.ref||v.ref.assignmentId===p.assignmentId)&&v.receipt?.requestKey===p.requestKey&&v.receipt.action==='h5.'+p.action&&v.receipt.targetId===p.assignmentId;}
export const h5AccessLost=e=>[401,403,410].includes(e?.status)||e?.binding||/CONSENT|REVOKED|EXPIRED|BINDING|PARTICIPATION|MODE_FORBIDDEN|FEATURE_NOT_ENABLED|ASSIGNMENT_MISMATCH/.test(e?.code||'');
export function createH5Client({fetchImpl=globalThis.fetch}={}){
 let epoch=0,controller=new AbortController();
 async function request(suffix='',{method='GET',body}={}){const t=epoch;let r;try{r=await fetchImpl('/api/questionnaire-h5/session'+suffix,{method,mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',referrer:'/',referrerPolicy:'same-origin',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]),headers:{Accept:'application/json','X-ResearchHub-Request':'session-v1',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}catch{if(t!==epoch)throw Object.assign(Error('旧请求已丢弃。'),{stale:true});throw Object.assign(Error('连接中断，请先核对当前状态。'),{unknown:method!=='GET'});}const v=await r.json().catch(()=>null);if(t!==epoch)throw Object.assign(Error('旧请求已丢弃。'),{stale:true});if(!r.ok)throw Object.assign(Error(typeof v?.message==='string'&&/[\u3400-\u9fff]/u.test(v.message)?v.message:r.status===409?'问卷已有变化，请核对当前状态。':r.status===404?'暂未查到记录，请稍后核对或联系研究团队。':r.status>=500?'服务暂不可用，填写内容仍保留，请稍后核对。':'当前邀请不可用，请联系研究团队。'),{status:r.status,code:v?.code,unknown:method!=='GET'&&r.status>=500});if(!v||typeof v!=='object')throw Object.assign(Error('当前结果暂不可核验，请重新核对。'),{unknown:method!=='GET'});return v;}
 return {invalidate(){epoch++;controller.abort();controller=new AbortController();},start:token=>request('',{method:'POST',body:{token}}),async read(assignmentId){const v=await request('?'+new URLSearchParams({expectedAssignmentId:assignmentId}));if(!validH5Session(v,assignmentId))throw Object.assign(Error('邀请内容已变化，请从原邮件重新进入。'),{binding:true});return v;},write:(action,{assignmentId,...body})=>request('/'+action,{method:'POST',body:{expectedAssignmentId:assignmentId,...body}}),receipt:p=>request('/receipts/'+p.requestKey+'?'+new URLSearchParams({operation:p.action,expectedAssignmentId:p.assignmentId}))};
}
export function captureModes(config){const modes=config?.allowedCaptureModes;if(modes===undefined)return ['researcher'];if(!Array.isArray(modes)||modes.some(v=>!['researcher','patient_h5'].includes(v))||new Set(modes).size!==modes.length)return [];return ['researcher','patient_h5'].filter(v=>modes.includes(v));}
export function captureModeOptions(form){
 const modes=form?.allowedCaptureModes===undefined?['researcher','patient_h5']:form.allowedCaptureModes;
 if(!Array.isArray(modes)||modes.some(v=>!['researcher','patient_h5'].includes(v))||new Set(modes).size!==modes.length)return [];
 return [{value:'researcher',label:'研究人员录入'},{value:'patient_h5',label:'受试者自填'},{value:'researcher,patient_h5',label:'研究人员录入或受试者自填'}].filter(option=>option.value.split(',').every(mode=>modes.includes(mode)));
}
export function emailStatus(v){if(v?.revoked)return '邀请已撤销';if(v?.submitted)return '问卷已提交';if(v?.redeemed)return '已打开问卷，等待提交';if(v?.expiresAt&&Date.parse(v.expiresAt)<=Date.now())return '邀请已过期';return ({accepted:'邮件服务商已接受，尚未确认送达',rejected:'邮件服务明确拒绝',unknown:'发送结果未知，请核对；不要重复发送'})[v?.delivery?.status]||'邀请状态待核对';}
