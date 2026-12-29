import {enrollmentRequestHash} from './enrollment-check-session.js';
const valid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const isSubjectRoute=(page,search='')=>['s03','s04'].includes(page)&&new URLSearchParams(search).has('formalSubjects');
export function readSubjectRoute(page,search=''){const p=new URLSearchParams(search),allowed=page==='s04'?['formalSubjects','studyId','subjectId','returnVisitId']:['formalSubjects','studyId'];if(!isSubjectRoute(page,search)||p.get('formalSubjects')!=='1'||[...p.keys()].some(k=>!allowed.includes(k)||p.getAll(k).length!==1)||!valid(p.get('studyId'))||p.has('returnVisitId')&&!valid(p.get('returnVisitId'))||page==='s04'&&!valid(p.get('subjectId')))throw Error('被试链接无效，请从研究概览重新进入。');return {studyId:p.get('studyId'),subjectId:p.get('subjectId'),...(p.has('returnVisitId')?{returnVisitId:p.get('returnVisitId')}:{})};}
export function subjectUrl(page,studyId,subjectId,returnVisitId){if(returnVisitId!==undefined&&(page!=='s04'||!valid(returnVisitId))||!['s03','s04'].includes(page)||!valid(studyId)||page==='s04'&&!valid(subjectId)||page==='s03'&&subjectId)throw Error('被试链接无效。');return '/pages/'+page+'/?'+new URLSearchParams({formalSubjects:'1',studyId,...(subjectId?{subjectId}:{}),...(returnVisitId?{returnVisitId}:{})});}
export function subjectHeader(config,page,search){
 if(!isSubjectRoute(page,search))return config;
 const crumbs=[['我的工作台','p01']];
 let route;
 try{route=readSubjectRoute(page,search);}
 catch{return {...config,title:'受试者',actions:[],nav:undefined,crumbs:[...crumbs,['受试者']]};}
 const title=page==='s03'?'受试者管理':'受试者详情';
 crumbs.push(['研究概览','s01',{researchStudy:'1',studyId:route.studyId}]);
 if(page==='s04')crumbs.push(['受试者管理','s03',{formalSubjects:'1',studyId:route.studyId}]);
 crumbs.push([title]);
 return {...config,title,description:'',meta:'',actions:[],nav:undefined,crumbs};
}
export function validSubjectPending(p,scope,now=Date.now()){if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['actor','authVersion','studyId','subjectId','createdAt','path','method','body','requestHash','protocolId','url'].includes(k))||p.actor!==scope.actor||p.authVersion!==scope.authVersion||p.studyId!==scope.studyId||p.subjectId!==scope.subjectId||p.url!==undefined&&p.url!==scope.url||p.requestHash!==undefined&&!digest(p.requestHash)||p.protocolId!==undefined&&!valid(p.protocolId)||(!Number.isSafeInteger(p.authVersion)||p.authVersion<0)||!Number.isFinite(p.createdAt)||p.createdAt>now||now-p.createdAt>=900000||p.method!=='POST'||!p.body||typeof p.body!=='object'||!valid(p.body.requestKey))return false;const root='/research-studies/'+encodeURIComponent(scope.studyId)+'/subjects';if(!scope.subjectId)return p.path===root&&Object.keys(p.body).every(k=>['requestKey','subjectId'].includes(k))&&valid(p.body.subjectId)&&p.body.subjectId.length<=64;const base=root+'/'+encodeURIComponent(scope.subjectId)+'/participation',b=p.body;if(![base+'/events',base+'/enroll'].includes(p.path)||Object.keys(b).some(k=>!['requestKey','expectedPolicyVersionId','expectedPolicyHash','expectedLastEventId',...(p.path===base+'/events'?['event']:[])].includes(k))||!valid(b.expectedPolicyVersionId)||!digest(b.expectedPolicyHash)||Object.hasOwn(b,'expectedLastEventId')&&b.expectedLastEventId!==null&&!valid(b.expectedLastEventId))return false;if(p.path===base+'/events')return !!b.event&&typeof b.event==='object'&&!Array.isArray(b.event)&&Object.keys(b.event).every(k=>['kind','decision','effectiveAt','evidence','reason','method','signer','textVersion','scope'].includes(k))&&['screening','research_consent','data_use_consent','exit'].includes(b.event.kind)&&typeof b.event.decision==='string'&&Object.values(b.event).every(v=>typeof v==='string'&&v.length<=5000);return true;}
export function participationIssueLabel(code){const names={screening:'筛选',research_consent:'研究参与同意',data_use_consent:'数据使用同意'};for(const [prefix,name] of Object.entries(names)){if(code===prefix+'_missing')return name+'尚未记录';if(code===prefix+'_withdrawn')return name+'已撤回';if(code===prefix+'_failed')return name+'决定为不合格';if(code===prefix+'_policy_missing')return name+'政策尚未确认';if(code===prefix+'_evidence_missing')return name+'依据尚不完整';}return ({screening_method_unsupported:'当前筛选方式尚不支持',research_consent_version_mismatch:'研究参与同意版本需核对',data_use_consent_scope_mismatch:'数据使用同意范围需核对'})[code]||'参与条件尚需核对';}
export function makeSubjectTombstone(p){return {actor:p.actor,authVersion:p.authVersion,studyId:p.studyId,subjectId:p.subjectId,kind:p.path.endsWith('/events')?'events':p.path.endsWith('/enroll')?'enroll':'create',requestKey:p.body.requestKey,...(p.url!==undefined?{url:p.url}:{}),...(p.requestHash?{requestHash:p.requestHash,...(p.subjectId?{protocolId:p.protocolId,policyVersionId:p.body.expectedPolicyVersionId,policyHash:p.body.expectedPolicyHash,...(p.body.event?{eventKind:p.body.event.kind}:{})}:{})}:{})};}
export function validSubjectTombstone(p,scope){return !!p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(k=>['actor','authVersion','studyId','subjectId','kind','requestKey','requestHash','protocolId','policyVersionId','policyHash','eventKind','url'].includes(k))&&p.actor===scope.actor&&p.authVersion===scope.authVersion&&p.studyId===scope.studyId&&p.subjectId===scope.subjectId&&(p.url===undefined||p.url===scope.url)&&Number.isSafeInteger(p.authVersion)&&p.authVersion>=0&&valid(p.requestKey)&&(scope.subjectId?['events','enroll'].includes(p.kind):p.kind==='create')&&(p.requestHash===undefined||digest(p.requestHash)&&(!scope.subjectId||valid(p.protocolId)&&valid(p.policyVersionId)&&digest(p.policyHash)&&(p.kind!=='events'||['screening','research_consent','data_use_consent','exit'].includes(p.eventKind))));}
export function validSubjectReceipt(value,t){const p=value?.receipt,base=value?.studyId===t.studyId&&p?.requestKey===t.requestKey&&p.action===({create:'subject.create',events:'participation.record',enroll:'participation.enroll'})[t.kind]&&p.targetId===(t.kind==='create'?t.studyId:t.subjectId)&&(t.kind!=='create'||valid(value.subject?.id));if(!base||!t.requestHash||t.kind==='create')return base;if(p.proofVersion!==1||p.requestHash!==t.requestHash||p.actorId!==t.actor||p.authVersion!==t.authVersion||p.studyId!==t.studyId||p.subjectId!==t.subjectId||p.protocolId!==t.protocolId||p.policyVersionId!==t.policyVersionId||p.policyHash!==t.policyHash||value.subject?.id!==t.subjectId||value.protocol?.id!==t.protocolId||value.policy?.id!==t.policyVersionId||value.policy.contentHash!==t.policyHash)return false;return t.kind==='events'?p.eventKind===t.eventKind&&value.event?.id===p.eventId&&value.event?.sequence===p.eventSequence:value.enrollment?.subjectId===t.subjectId&&value.enrollment?.protocolVersionId===t.protocolId&&value.enrollment?.status==='enrolled'&&valid(value.enrollment.id);}

// S03 has one canonical POST body. Match it even when only the receipt marker
// remains. A code in the subject list is not proof that this request committed.
export async function matchesSubjectCreation(result,marker,body){
 if(marker.kind!=='create'||!validSubjectReceipt(result,marker))return false;
 const subjectId=result.subject?.subjectId;
 if(!valid(subjectId)||subjectId.length>64||body&&body.subjectId!==subjectId)return false;
 return !marker.requestHash||marker.requestHash===await enrollmentRequestHash({requestKey:marker.requestKey,subjectId});
}

// Only an explicit missing-receipt response can allow an operator to retry.
// Network errors, unrelated 404s, and stale/mismatched results never do.
export async function readSubjectCreation(p,scope,isCurrent,{fetchImpl=globalThis.fetch,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const marker=p.kind?p:makeSubjectTombstone(p);
 if(marker.kind!=='create'||!validSubjectTombstone(marker,scope))return {status:'mismatch'};
 const path='/api/research-studies/'+encodeURIComponent(scope.studyId)+'/subjects/receipts/'+encodeURIComponent(marker.requestKey);
 let status='unavailable';
 // Three bounded reads can span a release handoff without extending the POST.
 for(const delay of [0,750,1750]){
  if(delay)await pause(delay);
  if(!isCurrent())return {status:'stale'};
  try{
   const response=await fetchImpl(path,{method:'GET',credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Accept:'application/json'}});
   if(!isCurrent())return {status:'stale'};
   if([401,403].includes(response.status))return {status:'denied',httpStatus:response.status};
   if(response.status>=500||[408,499].includes(response.status)){status='unavailable';continue;}
   const result=await response.json();
   if(response.status===404&&result?.code==='RESEARCH_RECEIPT_NOT_FOUND'){status='missing';continue;}
   if(!response.ok)return {status:'unavailable'};
   if(!await matchesSubjectCreation(result,marker,p.body))return {status:'mismatch'};
   return isCurrent()?{status:'confirmed',subject:result.subject}:{status:'stale'};
  }catch{status='unavailable';}
 }
 return {status};
}
