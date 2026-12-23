import {randomUUID} from 'node:crypto';
import {routeDigest} from '../ai-agent/skill-routing.mjs';
import {monitorPreview,monitorCycle} from '../ai-agent/research-monitor.mjs';

const day=86400000,lease=150000,action='hub.review.monitor',schema='rh-literature-monitor.v1';
const fail=(status=403,code='MONITOR_RESTRICTED')=>{throw Object.assign(Error(code),{status,code});};
const input=()=>fail(400,'MONITOR_INPUT');
const changed=()=>fail(409,'MONITOR_CHANGED');
const id=n=>typeof n==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(n);
const iso=n=>new Date(n).toISOString();
function bind(user,ref){
 const {tenantId,accountId,studyGroupId,researchProjectId}=user;
 if(![tenantId,accountId,studyGroupId,researchProjectId,ref.sessionId,ref.messageId].every(id)||
    !Number.isSafeInteger(user.authVersion)||!/^[a-f0-9]{64}$/.test(ref.version))input();
 const scope={tenantId,accountId,studyGroupId,researchProjectId};
 return {...scope,action,target:routeDigest({schema,scope,ref})};
}
const active=m=>['waiting','checking'].includes(m?.state);
const expiry=(row,time)=>active(row)&&row.end<=time?{...row,state:'expired',due:null}:row;
const summary=m=>m?{state:m.state,createdAt:iso(m.start),until:iso(m.end),next:m.due?iso(m.due):null,
 attempt:m.attempt,revision:m.revision}:null;
async function latest(tx,where){
 const r=await tx.auditLog.findFirst({where,orderBy:[{createdAt:'desc'},{id:'desc'}],select:{meta:true}});
 if(r&&r.meta?.schema!==schema)changed();
 return r?.meta??null;
}
async function put(tx,where,data){
 const meta={...data,revision:randomUUID()};
 await tx.auditLog.createMany({data:{...where,meta}});
 return meta;
}

// Only bounded routing metadata crosses the tenant worker boundary. No title,
// query, identity set or result is read until the subscription is claimed.
export function createDueReader(prisma,tenantId){
 let afterGroup,afterProject;
 return async()=>{
  const ids=await prisma.withTenantTransaction(tenantId,undefined,undefined,tx=>tx.studyGroup.findMany({
   where:{tenantId,status:'active',...(afterGroup&&{id:{[afterProject?'gte':'gt']:afterGroup}})},
   select:{id:true},orderBy:{id:'asc'},take:5}));
  const rows=[];
  let room=24;
  for(const {id:g} of ids){
   const projects=await prisma.withTenantTransaction(tenantId,g,undefined,tx=>tx.researchProject.findMany({
    where:{tenantId,studyGroupId:g,status:'active',...(g===afterGroup&&afterProject&&{id:{gt:afterProject}})},
    select:{id:true},orderBy:{id:'asc'},take:room+1}));
   afterGroup=g;afterProject=undefined;
   for(const {id:p} of projects){
    if(room===0)return rows;
    const batch=await readDue(prisma,tenantId,g,p);
    afterProject=p;
    rows.push(...batch);room--;
    if(rows.length>=8)return rows;
   }
   afterProject=undefined;
   if(!room)return rows;
  }
  if(ids.length<5)afterGroup=undefined;
  return rows;
 };
}
export const readDue=(prisma,tenantId,group,project)=>prisma.withTenantTransaction(tenantId,group,project,tx=>tx.$queryRaw`
 WITH last AS (
  SELECT DISTINCT ON (target) "accountId","studyGroupId","researchProjectId",
   meta->>'revision' AS revision,meta->>'state' AS state,
   meta->>'authVersion' AS auth,meta->'ref' AS ref,meta->>'due' AS due,meta->>'end' AS expiry
  FROM public.audit_log
  WHERE "tenantId"=${tenantId} AND "studyGroupId"=${group} AND "researchProjectId"=${project} AND action='hub.review.monitor'
   AND "createdAt">NOW()-INTERVAL '8 days'
  ORDER BY target,"createdAt" DESC,id DESC
 )
 SELECT "accountId","studyGroupId","researchProjectId",auth::int AS "authVersion",revision,ref
 FROM last WHERE state IN ('waiting','checking') AND due::bigint<=extract(epoch FROM now())*1000
  AND expiry::bigint>extract(epoch FROM now())*1000
 ORDER BY due LIMIT 8`);

export function createLiteratureMonitor({tenantId,transaction,authorize,snapshot,due,preview=monitorPreview,cycle=monitorCycle,now=Date.now}){
 let stopped=false,timer,controller,task;
 async function validate(tx,user,ref,where,prior){
  if(user.tenantId!==tenantId)fail();
  const actor=await authorize(tx,user,ref.sessionId);
  const source=await snapshot(tx,actor,ref);
  if(!source||source.version!==ref.version||source.review?.frozen||source.review?.topic!==source.plan?.topic)changed();
  const query=preview(source);
  const hash=routeDigest({schema,target:where.target,query,interval:day,duration:7*day,limit:10,authVersion:user.authVersion});
  if(prior&&prior.hash!==hash)changed();
  return {source,query,hash};
 }
 const inspect=(user,ref)=>transaction(user,async tx=>{
  const where=bind(user,ref),m=expiry(await latest(tx,where),now());
  let checked;
  try{checked=await validate(tx,user,ref,where,active(m)?m:null);}
  catch(e){if(!active(m))throw e;return {record:summary(m),restricted:true};}
  const same=m&&m.hash===checked.hash;
  const record=summary(m);
  const allow=!!same&&['waiting','checking','expired','limit'].includes(m.state);
  return {preview:checked.query,consent:checked.hash,record,
   updates:allow?m.updates:[],last:allow?m.last:null};
 });
 const set=(user,ref,body)=>transaction(user,async tx=>{
  const where=bind(user,ref),m=expiry(await latest(tx,where),now());
  if(!body||!['subscribe','stop'].includes(body.action))input();
  if(body.action==='stop'){
   if(Object.keys(body).sort().join()!=='action,revision'||!id(body.revision))input();
   if(!active(m))return {record:summary(m)};
   if(m.revision!==body.revision)changed();
   const saved=await put(tx,where,{...m,state:'stopped',due:null,seen:null,last:null,updates:[]});
   return {record:summary(saved)};
  }
  if(Object.keys(body).sort().join()!=='action,consent,revision'||!Object.hasOwn(body,'revision'))input();
  if((m?.revision??null)!==body.revision)changed();
  const {hash}=await validate(tx,user,ref,where);
  if(hash!==body.consent||active(m))changed();
  const start=now();
  const saved=await put(tx,where,{schema,hash,ref,authVersion:user.authVersion,state:'waiting',start,end:start+7*day,
   due:start,attempt:0,seen:null,last:null,updates:[]});
  return {record:summary(saved)};
 });
 async function processOne({ref,revision,...route},signal){
  const user={...route,tenantId},where=bind(user,ref);
  const admission=await transaction(user,async tx=>{
   const m=expiry(await latest(tx,where),now());
   if(stopped||signal.aborted||!active(m)||m.revision!==revision||m.due>now())return;
   try{
    const {source}=await validate(tx,user,ref,where,m);
    const claim=await put(tx,where,{...m,due:now()+lease,state:'checking',attempt:m.attempt+1});
    return {source,claim};
   }catch(e){
    if(![401,403,404,409,422].includes(e.status??e.getStatus?.()))throw e;
    await put(tx,where,{...m,state:'restricted',due:null,seen:null,updates:[],last:null});
   }
  });
  if(!admission)return;
  const {source,claim}=admission;
  async function stillCurrent(tx){
   const m=expiry(await latest(tx,where),now());
   if(stopped||signal.aborted||m?.state!=='checking'||m.revision!==claim.revision||m.due<=now())changed();
   await validate(tx,user,ref,where,claim);
  }
  const gate=()=>transaction(user,async tx=>{await stillCurrent(tx);return true;});
  // The read deadline must not cancel the transaction that records its failure.
  // Shutdown, revision, lease and permissions are still checked before writing.
  const readSignal=AbortSignal.any([signal,AbortSignal.timeout(100000)]);
  let result;
  try{
   result=await cycle({snapshot:source,previous:claim.seen,signal:readSignal,authorize:gate});
   if(result.status==='complete')readSignal.throwIfAborted();
  }
  catch(e){
   if(stopped||signal.aborted||e.code==='MONITOR_CHANGED')throw e;
   if([401,403,404,409,422].includes(e.status??e.getStatus?.())){
    return transaction(user,async tx=>{
     const m=await latest(tx,where);
     if(m?.revision===claim.revision)await put(tx,where,{...m,state:'restricted',due:null,seen:null,updates:[],last:null});
    });
   }
   result={status:'failed',reason:readSignal.aborted?'RESEARCH_INDEX_TIMEOUT':'MONITOR_FETCH_FAILED',receipts:[],added:[]};
  }
  await transaction(user,async tx=>{
   await stillCurrent(tx);
   const at=now(),next=at+day,complete=result.status==='complete';
   const updates=complete&&result.added.length?[...claim.updates,{at:iso(at),added:result.added}]:claim.updates;
   const last={at:iso(at),status:result.status,reason:result.reason,receipts:result.receipts,added:complete?result.added.length:0};
   const limited=result.status==='limit';
   await put(tx,where,{...claim,seen:complete?result.seen:claim.seen,updates,last,
    due:limited||next>=claim.end?null:next,state:limited?'limit':next>=claim.end?'expired':'waiting'});
  });
 }
 async function tick(signal){
  for(const item of await due()){
   if(signal.aborted||stopped)break;
   try{await processOne(item,signal);}
   catch(e){if(!stopped&&e.code!=='MONITOR_CHANGED')console.warn('RESEARCH_MONITOR_CYCLE_NOT_PUBLISHED');}
  }
 }
 function schedule(){
  if(stopped)return;
  timer=setTimeout(()=>{
   task=tick(controller.signal).catch(()=>console.warn('RESEARCH_MONITOR_QUEUE_UNAVAILABLE')).finally(schedule);
  },30000);
  timer.unref?.();
 }
 return {inspect,set,tick,start(){if(!controller){controller=new AbortController();schedule();}},
  async stop(){stopped=true;clearTimeout(timer);controller?.abort();await task;}};
}
