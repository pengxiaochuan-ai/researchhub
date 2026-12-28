import {validAnalysisPlan,validAnalysisPreview,validAnalysisSnapshot,validAnalysisResult,analysisUrl} from './formal-analysis-session.js';
import {fullStudyInputHash,validFullStudyPlan,validFullStudyPreview} from './full-study-ui-session.js';
import {methodsUrl} from './formal-methods-session.js';

const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const nullableId=v=>v===null||id(v);
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const changed=()=>Error('身份、页面或固定来源已变化，请返回原记录核对。');
export const analysisJobKey=p=>'rh-analysis-job:v2:'+p.actor+':'+p.authVersion+':'+p.studyId;
export const analysisJobCancelKey=p=>'rh-analysis-job-cancel:v2:'+p.actor+':'+p.authVersion+':'+p.studyId+':'+p.jobId;
const markerFields=['version','branch','mode','tenantId','actor','authVersion','studyId','url','planId','contentHash','reviewId','reviewSequence','previewHash','releaseKey','releaseHash','createKey','createHash','snapshotId','manifestHash','jobId','pending'];
export function validAnalysisJobMarker(p){return exact(p,markerFields)&&p.version===2&&['ordinary','full'].includes(p.branch)&&['release','fixed'].includes(p.mode)&&['tenantId','actor','studyId','planId','reviewId','createKey'].every(k=>id(p[k]))&&count(p.authVersion)&&Number.isSafeInteger(p.reviewSequence)&&p.reviewSequence>0&&['contentHash'].every(k=>hash(p[k]))&&typeof p.url==='string'&&/^https?:\/\//.test(p.url)&&[null,'release','create'].includes(p.pending)&&nullableId(p.snapshotId)&&nullableId(p.jobId)&&(p.snapshotId===null?p.createHash===null:hash(p.createHash))&&(p.manifestHash===null||hash(p.manifestHash))&&(p.mode==='fixed'?p.releaseKey===null&&p.releaseHash===null&&p.previewHash===null&&id(p.snapshotId)&&hash(p.manifestHash):id(p.releaseKey)&&hash(p.releaseHash)&&hash(p.previewHash));}
export function validAnalysisJob(job,studyId,jobId){const p=job?.progress,r=job?.result;return !!job&&id(job.id)&&(!jobId||job.id===jobId)&&job.studyId===studyId&&['ordinary','full'].includes(job.branch)&&['queued','running','recovering','cancelling','cancelled','blocked','failed','completed'].includes(job.status)&&['snapshotId','planId'].every(k=>id(job[k]))&&hash(job.manifestHash)&&typeof job.createdAt==='string'&&Number.isFinite(Date.parse(job.createdAt))&&exact(r,['runId','runGroupId'])&&nullableId(r.runId)&&nullableId(r.runGroupId)&&(job.branch==='ordinary'?r.runGroupId===null:r.runId===null)&&exact(p,['total','published','unfinished','failed','cancelled','needsInput'])&&Object.values(p).every(count)&&p.total>0&&p.total===p.published+p.unfinished+p.failed+p.cancelled&&p.needsInput<=p.published&&exact(job.capabilities,['canRequestCancellation'])&&typeof job.capabilities.canRequestCancellation==='boolean'&&typeof job.serviceAvailable==='boolean'&&(job.issue===null||exact(job.issue,['code','message'])&&id(job.issue.code)&&typeof job.issue.message==='string'&&job.issue.message.length<=1000);}
export const canRequestJobCancellation=job=>['queued','running','recovering'].includes(job?.status)&&job.capabilities?.canRequestCancellation===true;
const cancelFields=['version','actor','authVersion','studyId','jobId','url','requestKey','requestHash'];
export function validAnalysisJobCancel(p){return exact(p,cancelFields)&&p.version===2&&['actor','studyId','jobId','requestKey'].every(k=>id(p[k]))&&count(p.authVersion)&&hash(p.requestHash)&&typeof p.url==='string'&&/^https?:\/\//.test(p.url);}
export function readAnalysisJobBlocker(storage,{actor,studyId}){if(!id(actor)||!id(studyId))return null;const fallback={message:'原分析操作尚待核对，请先返回原页面。',url:analysisUrl(studyId)};try{if(!count(storage.length)||typeof storage.key!=='function')return fallback;for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k?.startsWith('rh-analysis-job:v2:'+actor+':')&&k.endsWith(':'+studyId)){const p=JSON.parse(storage.getItem(k));if(p)return validAnalysisJobMarker(p)&&p.actor===actor&&p.studyId===studyId?{...fallback,url:p.url}:fallback;}}return null;}catch{return fallback;}}
export function analysisJobResultURL(job){if(!job)return null;return job.branch==='full'?(job.result.runGroupId?analysisUrl(job.studyId,{runGroupId:job.result.runGroupId}):null):(job.result.runId?methodsUrl(job.studyId,{runId:job.result.runId}):null);}
export function nativeAnalysisJobURL(run,studyId){const m=run?.environment?.researchAnalysisJob;return run?.studyId===studyId&&id(run.id)&&exact(m,['version','jobId','targetId','bindingHash'])&&m.version===1&&id(m.jobId)&&id(m.targetId)&&hash(m.bindingHash)?analysisUrl(studyId,{jobId:m.jobId}):null;}
export function fullAnalysisJobURL(group,studyId){return group?.studyId===studyId&&id(group.id)&&group.runGroupId===group.id&&id(group.jobId)?analysisUrl(studyId,{jobId:group.jobId}):null;}
export function analysisSnapshotKind(s){if(s?.basis?.rootSnapshotId||s?.manifest?.rootSnapshotId||s?.manifest?.schemaVersion==='full-study-simulation-slice-v2')return 'child';return s?.manifest?.schemaVersion==='full-study-simulation-root-v2'?'full':'ordinary';}

// A separate transport/version: a Job is never presented as a Native Run or group.
export function createAnalysisJobStart({branch,studyId,request,storage,current,key=()=>crypto.randomUUID(),now=()=>Date.now(),onChange=()=>{},legacyBlocker=()=>null}){
 const owner={...current()};
 const receiptMissing=new WeakMap();
 async function readReceipt(path,kind){try{return await request(path);}catch(e){if(e&&typeof e==='object'&&e.status===404)receiptMissing.set(e,kind);throw e;}}
 const base='/research-studies/'+studyId+'/analysis';let checkpoint=null,prepared=null,reason=null,job=null,cancelCheckpoint=null,cancelRetryable=false,busy=false,reading=false,restored=false,disposed=false,error='',phase='',requiresProof=false,retryable=false,releaseConfirmed=false,accepted=false,preparing=false;
 const state=()=>({transport:'jobs',checkpoint:checkpoint?structuredClone(checkpoint):null,cancelCheckpoint:cancelCheckpoint?structuredClone(cancelCheckpoint):null,cancelRetryable,job:job?structuredClone(job):null,confirming:!!prepared,busy:busy||preparing,reading,restored,error,phase,requiresProof,retryable,releaseConfirmed,accepted,dirty:busy||!!checkpoint&&!accepted||!!cancelCheckpoint,result:null});
 const emit=()=>{if(!disposed)onChange(state());};
 function live(p,{write=false}={}){const c=current();if(disposed||c.live===false||c.url!==owner.url||c.actor!==owner.actor||c.authVersion!==owner.authVersion||c.actor!==p.actor||c.authVersion!==p.authVersion||write&&c.url!==p.url)throw changed();const a=new URL(c.url),b=new URL(p.url);if(a.origin!==b.origin||a.searchParams.get('studyId')!==studyId||b.searchParams.get('studyId')!==studyId)throw changed();if(write&&p.planId&&c.plan&&!binding(c.plan,p)||write&&p.snapshotId&&c.snapshotId&&c.snapshotId!==p.snapshotId)throw changed();return c;}
 async function auth(p){return validateIdentity(await request('/auth/me'),p);}
 function validateIdentity(me,p){if(!id(me.accountId)||!id(me.tenantId)||!count(me.authVersion))throw changed();const c=current();if(disposed||c.live===false||c.url!==owner.url||c.actor!==owner.actor||c.authVersion!==owner.authVersion||c.actor!==me.accountId||c.authVersion!==me.authVersion||p&&(me.accountId!==p.actor||me.authVersion!==p.authVersion||p.tenantId&&me.tenantId!==p.tenantId))throw changed();return me;}
 function save(p){if(!validAnalysisJobMarker(p))throw Error('分析核对记录无效，已停止发送。');persist(analysisJobKey(p),p);checkpoint=p;emit();}
 function persist(k,p){const text=JSON.stringify(p);try{storage.setItem(k,text);if(storage.getItem(k)!==text)throw Error();}catch{throw Error('无法保留操作核对记录，请检查浏览器存储；尚未发送后续操作。');}}
 function blockers(p){const b=legacyBlocker(p)??readAnalysisJobBlocker(storage,p);if(b&&(!checkpoint||storage.getItem(analysisJobKey(p))!==JSON.stringify(checkpoint)))throw Error(b.message);}
 const binding=(p,c)=>p?.planId===c.planId&&p.studyId===studyId&&p.contentHash===c.contentHash&&p.review?.reviewId===c.reviewId&&p.review.sequence===c.reviewSequence&&p.review.decision==='approved';
 async function readPlan(c){const p=await request(base+'/plans/'+c.planId+'?limit=20');live(c);if(!(branch==='full'?validFullStudyPlan(p,studyId,c.planId):validAnalysisPlan(p,studyId,c.planId))||!binding(p,c))throw changed();return p;}
 async function readSnapshot(c,p,provided){const s=provided??await request(base+'/snapshots/'+c.snapshotId);live(c);const b=s?.basis,q=s?.qualityGate;if(branch==='ordinary'){if(analysisSnapshotKind(s)!=='ordinary'||!validAnalysisSnapshot(s,p,c.snapshotId)||b.manifestHash!==c.manifestHash||await fullStudyInputHash(s.manifest)!==b.manifestHash)throw changed();}else if(b?.studyId!==studyId||b.planId!==c.planId||b.planReviewId!==c.reviewId||b.snapshotId!==c.snapshotId||b.manifestHash!==c.manifestHash||analysisSnapshotKind(s)!=='full'||s.manifest.analysisPlan?.id!==c.planId||s.manifest.analysisPlan.contentHash!==c.contentHash||s.manifest.analysisPlan.reviewId!==c.reviewId||await fullStudyInputHash(s.manifest)!==c.manifestHash||q?.id!==b.qualityGateId||q?.version!==1||b.qualityGateVersion!==1||q.status!=='released'||q.manifestHash!==c.manifestHash||q.blockingCount!==0)throw changed();live(c);return s;}
 function freshReason(){if(!reason||now()-reason.at>=900000){reason=null;throw Error('放行理由已超时，请重新核对；不会自动重发。');}return reason.text;}
 async function releaseProof(c,value,p){const action=branch==='full'?'full.analysis.release':'analysis.release',v=value??await readReceipt(base+'/receipts/'+c.releaseKey+'?'+new URLSearchParams({action,targetId:c.planId}),'release');live(c);if(branch==='ordinary'?!validAnalysisResult(v,{...c,action:'release',requestKey:c.releaseKey}):v?.studyId!==studyId||v.planId!==c.planId||!id(v.snapshotId)||!hash(v.manifestHash)||!id(v.qualityGateId)||v.qualityGateVersion!==1||v.receipt?.action!==action||v.receipt.requestKey!==c.releaseKey||v.receipt.targetId!==c.planId)throw Error('原放行结果尚不能核对，请保留原记录。');if(c.snapshotId&&(c.snapshotId!==v.snapshotId||c.manifestHash!==v.manifestHash))throw changed();releaseConfirmed=true;reason=null;save({...c,snapshotId:v.snapshotId,manifestHash:v.manifestHash,createHash:await fullStudyInputHash({action:'analysis.job.create',studyId,body:{requestKey:c.createKey,snapshotId:v.snapshotId}}),pending:null});phase='数据已放行，正在核对固定来源';await readSnapshot(checkpoint,p??await readPlan(c));return checkpoint;}
 // Keep the exact v2 checkpoint format. Only a previously stored two-field
 // request digest can select the legacy request on recovery.
 async function createRequest(c){
  const body={requestKey:c.createKey,snapshotId:c.snapshotId};
  const digest=()=>fullStudyInputHash({action:'analysis.job.create',studyId,body});
  if(branch==='ordinary'&&c.mode==='fixed'){
   if(c.createHash&&c.createHash===await digest())return {body,hash:c.createHash};
   body.expectedBasisHash=await fullStudyInputHash({tenantId:c.tenantId,actor:c.actor,authVersion:c.authVersion,
    studyId,planId:c.planId,reviewId:c.reviewId,snapshotId:c.snapshotId,manifestHash:c.manifestHash});
  }
  const hash=await digest();
  if(c.createHash!==null&&hash!==c.createHash)throw changed();
  return {body,hash};
 }
 async function admission(c,value){const v=value??await readReceipt(base+'/job-receipts/'+c.createKey,'create');live(c);if(v?.studyId!==studyId||!validAnalysisJob(v.job,studyId)||current().jobId&&v.job.id!==current().jobId||v.job.branch!==branch||v.job.snapshotId!==c.snapshotId||v.job.planId!==c.planId||v.job.manifestHash!==c.manifestHash||v.receipt?.requestKey!==c.createKey||v.receipt.action!=='analysis.job.create'||v.receipt.targetId!==v.job.id||v.receipt.studyId!==studyId||v.receipt.authVersion!==c.authVersion||v.receipt.requestHash!==(await createRequest(c)).hash)throw Error('本次分析受理结果尚不能核对，请保留原记录。');live(c);job=v.job;checkpoint={...c,jobId:job.id,pending:null};accepted=true;requiresProof=false;retryable=false;prepared=null;reason=null;phase='分析已受理，离开页面后仍会继续';persist('rh-analysis-job-last:v2:'+c.actor+':'+c.authVersion+':'+studyId,{actor:c.actor,authVersion:c.authVersion,studyId,url:c.url,jobId:job.id});persist('rh-analysis-job-history:v2:'+c.actor+':'+c.authVersion+':'+studyId+':'+c.createKey,checkpoint);try{storage.removeItem(analysisJobKey(c));if(storage.getItem(analysisJobKey(c))!==null)throw Error();}catch{throw Error('分析已受理，原核对记录尚未归档，请先查看本次分析。');}emit();return job;}
 async function readJob(idValue){if(current().jobId&&current().jobId!==idValue)throw changed();const me=await auth(),scope={actor:me.accountId,authVersion:me.authVersion,url:current().url};const v=await request(base+'/jobs/'+idValue);live(scope);if(v?.studyId!==studyId||!validAnalysisJob(v.job,studyId,idValue))throw Error('当前分析状态暂不可核对，请保留原记录。');if(job&&job.id===idValue&&['branch','snapshotId','planId','manifestHash'].some(k=>job[k]!==v.job[k]))throw changed();job=v.job;phase='已读取本次分析状态';return job;}
 async function postCreate({sourceVerified=false}={}){
  const c=checkpoint;
  await auth(c);live(c,{write:true});blockers(c);
  const {body}=await createRequest(c);
  if(!sourceVerified){
   const plan=await readPlan(c);
   // The guarded POST reprojects and compares the entire released source
   // under the admission locks. Legacy and full requests keep both checks.
   if(!body.expectedBasisHash)await readSnapshot(c,plan);
  }
  live(c,{write:true});blockers(c);
  save({...c,pending:'create'});requiresProof=true;
  const v=await request(base+'/jobs',{method:'POST',body});
  live(c,{write:true});return admission(checkpoint,v);
 }
 async function sendRelease(){const c=checkpoint;await auth(c);const p=await readPlan(c),v=await request(base+'/plans/'+c.planId+'/preview');live(c,{write:true});const latest=current();if(!binding(latest.plan,c)||latest.preview?.manifestHash!==c.previewHash||!(branch==='full'?validFullStudyPreview(v,p):validAnalysisPreview(v,p))||v.manifestHash!==c.previewHash||p.capabilities.canReleaseSnapshot!==true||v.evaluation.status!=='review_required'||v.evaluation.blockingCount!==0)throw changed();blockers(c);const text=freshReason();if(await fullStudyInputHash({previewHash:c.previewHash,reason:text})!==c.releaseHash)throw changed();live(c,{write:true});freshReason();save({...c,pending:'release'});requiresProof=true;const value=await request(base+'/plans/'+c.planId+'/snapshots',{method:'POST',body:{requestKey:c.releaseKey,previewHash:c.previewHash,reason:text}});live(c,{write:true});await releaseProof(checkpoint,value,p);requiresProof=false;}
 async function run(fn,{read=false}={}){if(busy||reading||preparing)return false;if(read)reading=true;else busy=true;error='';emit();try{return await fn();}catch(e){if(!disposed){if([401,403].includes(e.status))job=null;error=(releaseConfirmed?'数据已放行。':'')+e.message;if(receiptMissing.get(e)===checkpoint?.pending&&checkpoint&&!accepted){requiresProof=true;retryable=checkpoint.pending==='create'||checkpoint.pending==='release'&&!!reason&&now()-reason.at<900000;}emit();}return false;}finally{busy=false;reading=false;emit();}}
 async function recoverOriginal(){const c=checkpoint;await auth(c);live(c);retryable=false;if(c.snapshotId){await createRequest(c);try{return await admission(c);}catch(e){if(receiptMissing.get(e)!=='create')throw e;}}if(c.mode==='release')await releaseProof(c);else await readSnapshot(c,await readPlan(c));if(!checkpoint.pending)save({...checkpoint,pending:'create'});return admission(checkpoint);}

 function ownCancel(){const me=current();return{actor:me.actor,authVersion:me.authVersion,studyId,jobId:job?.id,url:me.url};}
 async function cancelProof(p,value){const v=value??await readReceipt(base+'/jobs/'+p.jobId+'/cancellation-receipts/'+p.requestKey,'cancel');live(p);if(v?.studyId!==studyId||v.jobId!==p.jobId||v.status!=='cancelling'||v.receipt?.requestKey!==p.requestKey||v.receipt.action!=='analysis.job.cancel'||v.receipt.targetId!==p.jobId||v.receipt.authVersion!==p.authVersion||v.receipt.requestHash!==p.requestHash)throw Error('停止请求结果尚未确认，请保留原记录。');clearCancellation(p);phase='已请求停止，正在等待结算；已生成结果保留';await readJob(p.jobId);return v;}
 function clearCancellation(p){
  live(p);
  const k=analysisJobCancelKey(p);
  if(cancelCheckpoint!==p||storage.getItem(k)!==JSON.stringify(p))throw changed();
  storage.removeItem(k);cancelCheckpoint=null;cancelRetryable=false;
 }
 async function checkCancellation(p,{retry=false}={}){
  cancelRetryable=false;
  await auth(p);live(p,{write:retry});
  if(job&&job.id!==p.jobId)throw changed();
  try{return await cancelProof(p);}
  catch(e){if(receiptMissing.get(e)!=='cancel')throw e;}
  // A missing receipt alone never proves that another write is safe.
  live(p);
  const currentJob=await readJob(p.jobId);
  live(p,{write:retry});
  if(['completed','blocked','failed','cancelled','cancelling'].includes(currentJob.status)){
   clearCancellation(p);return currentJob;
  }
  if(!canRequestJobCancellation(currentJob))throw Error('当前无法停止分析，请核对任务状态和操作权限。');
  if(retry)return sendCancellation(p);
  cancelRetryable=p.url===current().url;
  throw Error(cancelRetryable?'尚未查到停止回执，当前分析仍可停止。':'尚未查到停止回执，请返回原页面核对。');
 }
 async function sendCancellation(p){
  live(p,{write:true});
  if(!canRequestJobCancellation(job)||job.id!==p.jobId||storage.getItem(analysisJobCancelKey(p))!==JSON.stringify(p))throw changed();
  cancelRetryable=false;
  let value;
  try{value=await request(base+'/jobs/'+p.jobId+'/cancellations',{method:'POST',body:{requestKey:p.requestKey}});}
  catch(e){
   if(e.status!==409||e.code!=='ANALYSIS_JOB_NOT_CANCELLABLE'||e.unknown)throw e;
   live(p);return checkCancellation(p);
  }
  live(p,{write:true});return cancelProof(p,value);
 }
 async function loadCancellation(){if(!job)return;const scope=ownCancel(),raw=storage.getItem(analysisJobCancelKey(scope));if(!raw)return;const p=JSON.parse(raw);if(!validAnalysisJobCancel(p)||p.actor!==scope.actor||p.authVersion!==scope.authVersion||p.studyId!==studyId||p.jobId!==job.id)throw Error('原停止请求暂不可核对，请保留记录。');cancelCheckpoint=p;return checkCancellation(p);}
 async function prepareOperation(fn){if(current().jobId)throw Error('请返回分析计划选择固定数据后开始新分析。');if(busy||reading||preparing||checkpoint&&!accepted||prepared||!restored)throw Error('请先核对原操作。');preparing=true;phase='正在核对本次分析数据';emit();try{return await fn();}finally{preparing=false;emit();}}
 const api={state,
  async restore(){return run(async()=>{const me=await auth(),scope={actor:me.accountId,authVersion:me.authVersion,studyId};const selected=current().jobId;if(id(selected)){restored=true;await readJob(selected);await loadCancellation();return job;}if(!count(storage.length)||typeof storage.key!=='function')throw Error('无法完整读取原操作记录，请检查浏览器存储。');const legacy=legacyBlocker(scope);if(legacy)throw Error(legacy.message);for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k?.startsWith('rh-analysis-job:v2:'+scope.actor+':')&&k.endsWith(':'+studyId)){const p=JSON.parse(storage.getItem(k));if(!validAnalysisJobMarker(p)||p.actor!==scope.actor||p.studyId!==studyId||p.authVersion!==scope.authVersion||p.branch!==branch)throw Error('原授权版本的分析操作仍需核对，记录已保留，不能另建分析。');checkpoint=p;requiresProof=true;phase='原操作结果待核对';}}
   restored=true;if(checkpoint){await recoverOriginal();}else{const text=storage.getItem('rh-analysis-job-last:v2:'+scope.actor+':'+scope.authVersion+':'+studyId);if(text){const p=JSON.parse(text);if(p.actor===scope.actor&&p.authVersion===scope.authVersion&&p.studyId===studyId&&p.url===current().url&&id(p.jobId))await readJob(p.jobId);}}
   await loadCancellation();return job;},{read:true});},
  async prepare({plan,preview,reason:text}){return prepareOperation(async()=>{if(typeof text!=='string'||!text.trim()||text.length>5000)throw Error('请填写放行理由。');const me=await auth(),p={version:2,branch,mode:'release',tenantId:me.tenantId,actor:me.accountId,authVersion:me.authVersion,studyId,url:current().url,planId:plan?.planId,contentHash:plan?.contentHash,reviewId:plan?.review?.reviewId,reviewSequence:plan?.review?.sequence,previewHash:preview?.manifestHash,releaseKey:key(),releaseHash:await fullStudyInputHash({previewHash:preview?.manifestHash,reason:text.trim()}),createKey:key(),createHash:null,snapshotId:null,manifestHash:null,jobId:null,pending:null};live(p,{write:true});blockers(p);if(!validAnalysisJobMarker(p)||!(branch==='full'?validFullStudyPlan(plan,studyId,p.planId)&&validFullStudyPreview(preview,plan):validAnalysisPlan(plan,studyId,p.planId)&&validAnalysisPreview(preview,plan))||plan.capabilities.canReleaseSnapshot!==true||preview.evaluation.status!=='review_required'||preview.evaluation.blockingCount!==0||!binding(current().plan,p)||current().preview?.manifestHash!==p.previewHash)throw changed();checkpoint=null;accepted=false;requiresProof=false;retryable=false;releaseConfirmed=false;prepared=p;reason={text:text.trim(),at:now()};phase='确认后放行当前数据并开始分析';emit();return p;});},
  async prepareReleased(snapshotId,match){
   return prepareOperation(async()=>{
    if(!id(snapshotId))throw changed();
    // Only consume the current click's reads here. postCreate still performs
    // independent live authorization, plan and source checks after confirmation.
    const me=match?validateIdentity(match.identity):await auth();
    const scope={actor:me.accountId,authVersion:me.authVersion,studyId,url:current().url};
    blockers(scope);
    const s=match?match.snapshot:await request(base+'/snapshots/'+snapshotId);
    live(scope,{write:true});
    if(analysisSnapshotKind(s)!==branch)throw Error('此数据属于整课题分析，请返回整课题分析。');
    const b=s?.basis,plan=match?match.plan:await request(base+'/plans/'+b?.planId+'?limit=20');
    const view=live(scope,{write:true});
    if(match&&(!plan?.capabilities?.canReleaseSnapshot||!view.plan||
       branch==='ordinary'&&view.preview?.manifestHash!==b?.manifestHash))throw changed();
    const p={version:2,branch,mode:'fixed',tenantId:me.tenantId,...scope,studyId,planId:b?.planId,contentHash:plan?.contentHash,reviewId:b?.planReviewId,reviewSequence:plan?.review?.sequence,previewHash:null,releaseKey:null,releaseHash:null,createKey:key(),createHash:null,snapshotId,manifestHash:b?.manifestHash,jobId:null,pending:null};
    p.createHash=(await createRequest(p)).hash;
    if(!validAnalysisJobMarker(p)||!(branch==='full'?validFullStudyPlan(plan,studyId,p.planId):validAnalysisPlan(plan,studyId,p.planId))||!binding(plan,p))throw changed();
    await readSnapshot(p,plan,s);live(p,{write:true});
    checkpoint=null;accepted=false;requiresProof=false;retryable=false;releaseConfirmed=false;prepared=p;phase='确认后分析当前已放行的固定数据';emit();return p;
   });
  },
  async confirm(){if(busy||reading||preparing)return false;if(!prepared)throw Error('当前确认已失效，请重新核对。');return run(async()=>{live(prepared,{write:true});blockers(prepared);checkpoint=null;accepted=false;save(prepared);prepared=null;job=null;if(checkpoint.mode==='release'){await sendRelease();return postCreate({sourceVerified:true});}return postCreate();});},
  recover(){if(cancelCheckpoint)return this.recoverCancellation();if(!checkpoint||accepted)return job?this.poll():Promise.resolve(false);return run(recoverOriginal,{read:true});},
  continue(){if(!checkpoint||accepted||!retryable)return Promise.reject(Error('请先只读核对原结果，再明确继续。'));return run(async()=>{live(checkpoint,{write:true});try{return await recoverOriginal();}catch(e){if(receiptMissing.get(e)!==checkpoint.pending)throw e;}live(checkpoint,{write:true});if(checkpoint.pending==='release'){await sendRelease();return postCreate({sourceVerified:true});}return postCreate({sourceVerified:true});});},
  openJob(jobId){if(!id(jobId))return Promise.reject(changed());return run(async()=>{await readJob(jobId);await loadCancellation();return job;},{read:true});},
  poll(){if(!job)return Promise.resolve(false);return run(()=>cancelCheckpoint?checkCancellation(cancelCheckpoint):readJob(job.id),{read:true});},
  requestCancellation(){if(!canRequestJobCancellation(job)||cancelCheckpoint)return Promise.resolve(false);return run(async()=>{const me=await auth(),scope=ownCancel();for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k?.startsWith('rh-analysis-job-cancel:v2:'+scope.actor+':')&&k.endsWith(':'+studyId+':'+scope.jobId)&&storage.getItem(k))throw Error('原停止请求仍需核对，记录已保留。');}const p={version:2,...scope,requestKey:key()};if(me.accountId!==p.actor||me.authVersion!==p.authVersion)throw changed();p.requestHash=await fullStudyInputHash({action:'analysis.job.cancel',studyId,jobId:p.jobId,body:{requestKey:p.requestKey}});live(p,{write:true});if(!validAnalysisJobCancel(p))throw changed();persist(analysisJobCancelKey(p),p);cancelCheckpoint=p;emit();return sendCancellation(p);});},
  recoverCancellation(){if(!cancelCheckpoint)return Promise.resolve(false);return run(()=>checkCancellation(cancelCheckpoint),{read:true});},
  continueCancellation(){if(!cancelCheckpoint)return Promise.reject(Error('请先核对原停止请求。'));return run(()=>checkCancellation(cancelCheckpoint,{retry:true}));},
  cancel(){if(busy||checkpoint&&!accepted)return false;prepared=null;reason=null;emit();return true;},expireReason(){if(reason&&now()-reason.at>=900000)reason=null;},clearReason(){reason=null;},returnURL(){return checkpoint&&checkpoint.url!==current().url?checkpoint.url:null;},dispose(){disposed=true;reason=null;prepared=null;}
 };return api;
}
