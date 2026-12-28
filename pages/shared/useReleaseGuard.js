import {analysisJobKey,validAnalysisJobMarker} from '../../src/analysis-job-session.js';
import {useEffect,useRef,useState} from 'react';
import {validAnalysisPlan,validAnalysisSnapshot,validAnalysisPreview} from '../../src/formal-analysis-session.js';
import {validFullStudyPlan,validFullStudyPreview,fullStudyInputHash} from '../../src/full-study-ui-session.js';

// A peer only wakes this page. Its messages are never used as release evidence.
export async function matchingRelease({request,branch,actor,authVersion,plan,preview},{starting=false}={}){
 const {studyId,planId}=plan,full=branch==='full';
 const base='/research-studies/'+studyId+'/analysis';
 const me=await request('/auth/me');
 if(!actor||me.accountId!==actor||!Number.isSafeInteger(authVersion)||me.authVersion!==authVersion)throw Error('登录身份发生变化，请重新进入。');
 // The displayed list is only a lookup hint. Only the freshly authorized list
 // can select the snapshot. Never reuse a response from another click or peer.
 const candidate=starting&&!full&&plan.snapshots?.find(item=>item.manifestHash===preview.manifestHash);
 const [fresh,read]=await Promise.all([
  request(base+'/plans/'+planId+'?limit=20'),
  candidate?request(base+'/snapshots/'+candidate.snapshotId):null
 ]);
 if(!(full?validFullStudyPlan:validAnalysisPlan)(fresh,studyId,planId)||fresh.contentHash!==plan.contentHash||fresh.review?.decision!=='approved'||fresh.review.reviewId!==plan.review?.reviewId||fresh.review.sequence!==plan.review.sequence)throw Error('计划或审批已变化，请重新核对。');
 const hash=full?await fullStudyInputHash({...preview.manifest,qualityEvaluation:preview.evaluation}):preview.manifestHash;
 let page=fresh,match;
 const cursors=new Set();
 for(;;){
  match=page.snapshots.find(s=>s.manifestHash===hash);
  if(match||!page.nextSnapshotsCursor)break;
  const cursor=page.nextSnapshotsCursor;
  if(typeof cursor!=='string'||cursors.has(cursor))throw Error('快照列表已有变化，请重新核对。');
  cursors.add(cursor);
  page=await request(base+'/plans/'+planId+'?'+new URLSearchParams({limit:'20',cursor}));
  if(!(full?validFullStudyPlan:validAnalysisPlan)(page,studyId,planId)||page.contentHash!==fresh.contentHash||page.review?.reviewId!==fresh.review.reviewId||page.review?.decision!=='approved'||page.review.sequence!==fresh.review.sequence)throw Error('分页期间计划或审批已变化。');
 }
 if(candidate&&candidate.snapshotId!==match?.snapshotId)throw Error('放行记录已变化，请重新核对。');
 if(!match)return null;
 const snap=candidate?read:await request(base+'/snapshots/'+match.snapshotId);
 const b=snap?.basis,q=snap?.qualityGate;
 if(b?.studyId!==studyId||b.planId!==planId||b.planReviewId!==fresh.review.reviewId||b.snapshotId!==match.snapshotId||b.manifestHash!==hash||
    q?.id!==b.qualityGateId||q?.version!==1||b.qualityGateVersion!==1||q.status!=='released'||q.blockingCount!==0||q.manifestHash!==hash||
    (full?snap.manifest?.schemaVersion!=='full-study-simulation-root-v2':!validAnalysisSnapshot(snap,fresh,match.snapshotId))||
    await fullStudyInputHash(snap.manifest)!==hash)throw Error('已有快照的固定来源暂不可核对，请重新读取。');
 if(starting){
  if(!fresh.capabilities.canReleaseSnapshot||(!full&&match.qualityGateId!==b.qualityGateId))throw Error('放行权限或记录已变化，请重新核对。');
  return {plan:fresh,snapshot:snap,identity:{accountId:me.accountId,tenantId:me.tenantId,authVersion:me.authVersion}};
 }
 return {plan:fresh,snapshot:snap};
}

// Keep only a digest for the interrupted operation. Reasons and source rows
// stay in memory. Old checkpoints without a digest require the exact receipt.
const proofKey=m=>'rh-release-preview:'+m.requestKey;
export function rememberRelease(m,hash){sessionStorage.setItem(proofKey(m),hash);}
export function clearRelease(m){if(m)try{sessionStorage.removeItem(proofKey(m));}catch{}}

// The old document can still receive a reply while the browser is fetching
// a reload of the plan URL. Leave the checkpoint for the incoming document.
export function watchReleaseNavigation(target,leaving){
 const pause=()=>{leaving.current=true;};
 const resume=()=>{leaving.current=false;};
 const events=['pageshow','pointerdown','keydown','click'];
 target.addEventListener('beforeunload',pause);
 for(const type of events)target.addEventListener(type,resume,true);
 return ()=>{
  target.removeEventListener('beforeunload',pause);
  for(const type of events)target.removeEventListener(type,resume,true);
 };
}

export default function useReleaseGuard(options){
 const leaving=useRef(false);
 useEffect(()=>watchReleaseNavigation(window,leaving),[]);
 const latest=useRef(options),checking=useRef(false),channel=useRef(null),attempted=useRef(null);
 const [validating,setValidating]=useState(false);
 latest.current=options;
 const {actor,authVersion,plan,branch,pending}=options;
 const live=useRef(true);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 async function findPeer(m,hash=sessionStorage.getItem(proofKey(m))){
  const o=latest.current,planId=m.planId;
  if(!hash||!planId||o.actor!==m.actor||o.authVersion!==m.authVersion||o.plan?.planId!==planId||o.plan.studyId!==m.studyId)return null;
  const preview=await o.request('/research-studies/'+m.studyId+'/analysis/plans/'+planId+'/preview');
  if(!(branch==='full'?validFullStudyPreview:validAnalysisPreview)(preview,o.plan)||preview.manifestHash!==hash||preview.evaluation?.blockingCount!==0)return null;
  const result=await matchingRelease({...o,preview});
  return live.current&&!leaving.current&&latest.current.actor===o.actor&&latest.current.authVersion===o.authVersion&&latest.current.plan?.planId===planId?result:null;
 }
 // A typed missing release receipt cannot establish job admission. Retain
 // the unproved intent separately, only adopting the independently read snapshot.
 async function resolveJobPeer(c,isCurrent){
  if(!validAnalysisJobMarker(c)||c.mode!=='release'||c.pending!=='release'||c.snapshotId||c.jobId||c.branch!==branch)return false;
  const match=await findPeer(c,c.previewHash);
  if(!match||!isCurrent()||latest.current.busy||latest.current.pending)return false;
  const key=analysisJobKey(c),text=sessionStorage.getItem(key);
  if(text!==JSON.stringify(c))return false;
  sessionStorage.setItem('rh-release-unproved:'+c.releaseKey,text);
  sessionStorage.removeItem(key);
  latest.current.adopt(match);
  return true;
 }
 function notify(){try{channel.current?.postMessage('refresh');}catch{}}
 async function guard(write){
  const o=latest.current;
  if(write&&o.refresh?.current&&!await o.refresh.current)return false;
  if(checking.current){
   if(write)o.setError('正在核对已有放行记录，本次尚未重新放行。');
   return false;
  }
  if(o.busy||o.pending||!o.preview||!o.plan||!o.verified||o.skip())return false;
  const run=async()=>{
   const current=()=>live.current&&!leaving.current&&latest.current.actor===o.actor&&latest.current.authVersion===o.authVersion&&latest.current.plan?.planId===o.plan.planId&&latest.current.preview?.manifestHash===o.preview.manifestHash&&latest.current.verified&&!latest.current.busy&&!latest.current.pending&&!latest.current.skip();
   if(!current())return false;
   const match=await matchingRelease(o);
   if(!current())return false;
   if(match){o.adopt(match);return false;}
   if(!write)return false;
   return write();
  };
  checking.current=true;if(write)setValidating(true);
  try{
   return write&&navigator.locks?.request?await navigator.locks.request('rh-release:'+o.branch+':'+o.plan.studyId+':'+o.plan.planId,run):await run();
  }catch(e){if(write&&!e.stale&&latest.current.actor===o.actor&&latest.current.authVersion===o.authVersion)o.setError(e.message);return false;}
  finally{checking.current=false;if(write&&live.current)setValidating(false);}
 }
 useEffect(()=>{
  if(!actor||!plan)return;
  function refresh(){
   const o=latest.current;
   if(leaving.current||o.busy)return;
   if(o.pending){if(o.isRelease)o.recover();return;}
   if(o.preview)void guard();
  }
  let bus;
  try{
   bus=new BroadcastChannel(['rh-analysis-release',actor,authVersion,plan.studyId,plan.planId,branch].join(':'));
   bus.onmessage=refresh;channel.current=bus;
  }catch{}
  window.addEventListener('online',refresh);window.addEventListener('focus',refresh);
  return()=>{bus?.close();channel.current=null;window.removeEventListener('online',refresh);window.removeEventListener('focus',refresh);};
 },[actor,authVersion,plan?.studyId,plan?.planId,branch]);
 useEffect(()=>{
  if(!pending||!options.isRelease||options.busy)return;
  const check=()=>{const o=latest.current;if(!leaving.current&&o.pending===pending&&!o.busy)void o.recover();};
  const first=attempted.current===pending?null:setTimeout(()=>{attempted.current=pending;check();},900),timer=setInterval(()=>{if(!document.hidden)check();},15000);
  return()=>{clearTimeout(first);clearInterval(timer);};
 },[pending,options.isRelease,options.busy]);
 // Read-only lookup before the user decides. Never adopt a peer or start a job here.
 async function existingSnapshot(){
  const o=latest.current;
  if(o.refresh?.current&&!await o.refresh.current)throw Error('当前数据暂时无法核对，请重试。');
  if(checking.current)throw Error('正在核对已有放行记录，请稍后重试。');
  if(!o.plan?.snapshots?.length&&!o.plan?.nextSnapshotsCursor)return null;
  if(!o.preview||!o.verified||o.busy||o.pending||o.skip())throw Error('请等待当前数据核对完成。');
  let match;
  checking.current=true;
  try{match=await matchingRelease(o,{starting:true});}
  finally{checking.current=false;}
  const now=latest.current;
  if(!live.current||leaving.current||o.actor!==now.actor||o.authVersion!==now.authVersion||
     !now.verified||now.busy||now.pending||now.skip()||now.plan?.planId!==o.plan.planId||
     now.plan?.review?.reviewId!==o.plan.review.reviewId||now.preview?.manifestHash!==o.preview.manifestHash)
   throw Error('数据或审批已变化，请重新核对。');
  return match;
 }
 return {guard,leaving,notify,findPeer,resolveJobPeer,validating,existingSnapshot,checking};
}
