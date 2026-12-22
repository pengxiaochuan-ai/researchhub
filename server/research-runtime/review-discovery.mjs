import {routeDigest} from '../ai-agent/skill-routing.mjs';
import {previewReviewDiscovery,runReviewDiscovery} from '../ai-agent/review-discovery.mjs';

const marker='rh-review-discovery.v1';
const fail=(status=403,code='REVIEW_DISCOVERY_RESTRICTED')=>{throw Object.assign(Error(code),{status,code});};
const invalid=()=>fail(400,'REVIEW_DISCOVERY_INPUT');
const key=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(value);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const scope=({tenantId,studyGroupId,researchProjectId,accountId})=>({tenantId,studyGroupId,researchProjectId,accountId});
const expires=135000;

// Persist receipts, never a user-supplied query. The network run does not hold
// a database connection. Each dispatch and final publication checks the exact
// source, current actor, both effective skills and the outstanding consent.
export function createDiscoveryService({transaction,snapshot,preview=previewReviewDiscovery,run=runReviewDiscovery,now=()=>new Date()}){
 async function access(tx,user,ref){
  if(!Object.values(scope(user)).every(key)||!key(ref.sessionId)||!key(ref.messageId)||!hash(ref.version)||!['trend','novelty'].includes(ref.kind))invalid();
  const source=await snapshot(tx,user,ref);
  if(!source||source.version!==ref.version||source.review?.frozen||source.plan?.topic!==source.review?.topic)fail();
  const input={kind:ref.kind,plan:source.plan,sources:source.sources,hypothesis:source.review.hypothesis,asOf:now().toISOString().slice(0,10)};
  const proposal=preview(input);
  const token=routeDigest({marker,kind:ref.kind,sessionId:ref.sessionId,messageId:ref.messageId,version:ref.version,...scope(user)});
  const where={...scope(user),action:'hub.review.discovery.'+ref.kind,target:token};
  return {where,input,proposal,previewHash:routeDigest({token,proposal})};
 }
 async function latest(tx,where,requestKey){
  const row=await tx.auditLog.findFirst({where:{...where,...requestKey&&{meta:{path:['requestKey'],equals:requestKey}}},
   orderBy:[{createdAt:'desc'},{id:'desc'}],select:{meta:true,createdAt:true}});
  if(!row)return null;
  const m=row.meta;
  if(m?.marker!==marker||!key(m.requestKey)||!hash(m.previewHash)||!['pending','complete','partial','failed'].includes(m.state))fail();
  return {requestKey:m.requestKey,previewHash:m.previewHash,state:m.state==='pending'&&now()-row.createdAt>expires?'interrupted':m.state,
   at:row.createdAt.toISOString(),result:m.result??null};
 }
 const view=(access,record)=>({preview:access.proposal,previewHash:access.previewHash,record});
 async function inspect(user,ref){
  return transaction(user,async tx=>{
   const bound=await access(tx,user,ref);
   return view(bound,await latest(tx,bound.where));
  });
 }
 async function execute(user,ref,body){
  if(!body||Object.keys(body).sort().join()!=='allowPublicSearch,previewHash,requestKey'||body.allowPublicSearch!==true||
   !key(body.requestKey)||body.requestKey.length<12||!hash(body.previewHash))invalid();
  const {requestKey,previewHash}=body;
  const admission=await transaction(user,async tx=>{
   const bound=await access(tx,user,ref);
   if(bound.previewHash!==previewHash)fail(409,'REVIEW_DISCOVERY_CHANGED');
   const existing=await latest(tx,bound.where,requestKey);
   if(existing){
    if(existing.previewHash!==previewHash)fail(409,'REVIEW_DISCOVERY_CHANGED');
    return {saved:view(bound,existing)};
   }
   const last=await latest(tx,bound.where);
   if(last?.state==='pending')return {saved:view(bound,last)};
   const meta={marker,requestKey,previewHash,state:'pending',allowPublicSearch:true};
   await tx.auditLog.createMany({data:{...bound.where,meta}});
   return {input:bound.input,meta};
  });
  if(admission.saved)return admission.saved;
  async function verify(tx){
   const bound=await access(tx,user,ref);
   const record=await latest(tx,bound.where);
   if(record?.requestKey!==requestKey||record.state!=='pending'||record.previewHash!==previewHash||bound.previewHash!==previewHash)
    fail(409,'REVIEW_DISCOVERY_CHANGED');
   return bound;
  }
  const authorize=()=>transaction(user,async tx=>{await verify(tx);return true;});
  let result;
  try{
   result=await run(admission.input,{authorize,signal:AbortSignal.timeout(95000)});
   if(!['complete','partial','failed'].includes(result?.status)||result.kind!==ref.kind||JSON.stringify(result).length>230000)
    result=null;
  }catch{result=null;}
  return transaction(user,async tx=>{
   const bound=await verify(tx),meta={...admission.meta,state:result?.status??'failed',result};
   await tx.auditLog.createMany({data:{...bound.where,meta}});
   return view(bound,await latest(tx,bound.where));
  });
 }
 return {inspect,execute};
}
