import {makeCatalogAssetUrl} from './research-assets-catalog-session.js';
const valid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const keys=['reportQa','assetId','version','studyGroupId','researchProjectId'];
export function readReportQaRoute(search){
 const p=new URLSearchParams(search);if(!p.has('reportQa'))return null;
 if([...p.keys()].some(k=>!keys.includes(k)||p.getAll(k).length!==1)||keys.some(k=>!p.has(k))||p.get('reportQa')!=='1'||!['assetId','studyGroupId','researchProjectId'].every(k=>valid(p.get(k)))||!/^[1-9][0-9]{0,5}$/.test(p.get('version')))return{invalid:true};
 return{assetId:p.get('assetId'),version:Number(p.get('version')),scope:{studyGroupId:p.get('studyGroupId'),researchProjectId:p.get('researchProjectId')}};
}
export function reportQaHref(scope,assetId,version){const p=new URLSearchParams({reportQa:'1',assetId,version:String(version),...scope});if(readReportQaRoute(p)?.invalid)throw Error('报告问答入口无效。');return'/pages/ai01/?'+p;}
export const reportQaPath=(id,v,suffix='')=>'/research-assets/'+encodeURIComponent(id)+'/versions/'+v+'/report-qa'+suffix;
export const materialStatusPath=(reportId,studyId)=>'/research-assets/report-sources/'+encodeURIComponent(reportId)+'/material-ai-status?studyId='+encodeURIComponent(studyId)+'&version=1';
export const materialApprovalPath=(reportId,studyId)=>'/research-assets/report-sources/'+encodeURIComponent(reportId)+'/material-ai-approvals?studyId='+encodeURIComponent(studyId);
export const materialRevocationPath=eventId=>'/research-assets/material-ai-basis/'+encodeURIComponent(eventId)+'/revocations';
export function reportQaRequestAllowed(method,path){
 if(method==='GET')return /^\/research-assets\/report-sources\/rh-formal-report-[A-Za-z0-9_-]{1,143}\/material-ai-status\?studyId=[A-Za-z0-9_-]{1,160}&version=1$/.test(path)
  ||/^\/research-assets\/[A-Za-z0-9_-]{1,160}\/versions\/[1-9][0-9]{0,5}\/report-qa$/.test(path);
 if(method!=='POST')return false;
 return /^\/research-assets\/[A-Za-z0-9_-]{1,160}\/versions\/[1-9][0-9]{0,5}\/(?:ai-consents|report-qa\/(?:search|fragment|generate|result|charge))$/.test(path)
  ||/^\/research-assets\/report-sources\/[A-Za-z0-9_-]{1,160}\/material-ai-approvals\?studyId=[A-Za-z0-9_-]{1,160}$/.test(path)
  ||/^\/research-assets\/material-ai-basis\/rhmabe-[A-Za-z0-9_-]{1,153}\/revocations$/.test(path);
}
export function reportQaCitationHref(scope,id,v,e){
 if(!/^rf-[0-9]{4}-[a-f0-9]{12}$/.test(e.id)||!/^[a-f0-9]{64}$/.test(e.quoteHash)||!Number.isSafeInteger(e.startLine)||!Number.isSafeInteger(e.endLine)||e.startLine<1||e.endLine<e.startLine)throw Error('报告来源位置无效。');
 return makeCatalogAssetUrl(scope,id,v)+'#'+new URLSearchParams({reportQa:'1',fragmentId:e.id,quoteHash:e.quoteHash,startLine:e.startLine,endLine:e.endLine});
}
export function readReportQaCitation(hash){
 const p=new URLSearchParams(hash.replace(/^#/,'')),allowed=['reportQa','fragmentId','quoteHash','startLine','endLine'];if(!p.has('reportQa'))return null;
 if([...p.keys()].some(k=>!allowed.includes(k)||p.getAll(k).length!==1)||allowed.some(k=>!p.has(k))||p.get('reportQa')!=='1'||!/^rf-[0-9]{4}-[a-f0-9]{12}$/.test(p.get('fragmentId'))||!/^[a-f0-9]{64}$/.test(p.get('quoteHash'))||!['startLine','endLine'].every(k=>/^[1-9][0-9]{0,5}$/.test(p.get(k)))||Number(p.get('endLine'))<Number(p.get('startLine')))return{invalid:true};
 return{id:p.get('fragmentId'),quoteHash:p.get('quoteHash'),startLine:Number(p.get('startLine')),endLine:Number(p.get('endLine'))};
}
export function reportQaLoginCandidate({pathname,search='',hash=''}){const quote=pathname==='/pages/a02/'?readReportQaCitation(hash):null;return pathname+search+(quote&&!quote.invalid?hash:'');}

// Status invalidation only. No identity, report identifier, or content is shared.
function reportAccessChannel(){
 try{return new BroadcastChannel('qiyan.report-access.v1');}catch{return null;}
}
export function notifyReportAccess(){
 const channel=reportAccessChannel();
 try{channel?.postMessage('recheck');}finally{channel?.close();}
}
export function watchReportAccess(refresh){
 const channel=reportAccessChannel();
 if(channel)channel.onmessage=event=>{if(event.data==='recheck')refresh();};
 let lastVisible=-Infinity;
 const visible=()=>{
  if(document.hidden)return;
  const now=performance.now();
  if(now-lastVisible<150)return;
  lastVisible=now;
  refresh();
 };
 document.addEventListener('visibilitychange',visible);
 window.addEventListener('pageshow',visible);
 window.addEventListener('focus',visible);
 return()=>{
  channel?.close();
  document.removeEventListener('visibilitychange',visible);
  window.removeEventListener('pageshow',visible);
  window.removeEventListener('focus',visible);
 };
}
