import {hasFeaturePair} from './feature-readiness.mjs';
import {randomUUID} from 'node:crypto';
import {only,validateMutation,researchError,requestHash,isTenantAdmin} from '../research-studies/contract.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {actions,deny,guard,stale,validateFeatureCommand} from './feature-flow-contract.mjs';
import {append,operation,records} from './feature-flow-records.mjs';
import {collectFeatureSources,availableSubjects,currentProtocol} from './feature-flow-sources.mjs';
import {approval,measureOriginals,releaseFeatures,projectReleased} from './feature-flow-measure.mjs';

const conflict=()=>{throw researchError(409,'FEATURE_DUPLICATE','已提交相同范围和参数。请刷新核对原计划。');};

async function present(ctx,plan,assignment){
 const {id,version,reason,definition,decisions,ownerId,status,protocolVersionId}=plan;
 const own=ctx.user.accountId===ownerId;
 const identity={id,version,own,status,reason:decisions[0].reason,decisions,protocolVersionId};
 const permitted=actions(status,own,ctx.admin).filter(action=>
  !assignment||assignment==='reviewer'||!['approve','release'].includes(action));
 if(status==='revoked'||status==='rejected')return {...identity,actions:[],inventory:[],definition};
 try{
  await collectFeatureSources(ctx,plan,plan);
  const projection=status==='paired'&&own?await projectReleased(ctx,plan):undefined;
  const inventory=plan.inventory.map(({row,code,registrationId,modality,sha256,acquisition,qualityStatus})=>({
    row,code,registrationId,modality,sha256,acquisition,qualityStatus,receipt:plan.measurements?.[registrationId]
  }));
  const subjectCodes=plan.roster.map(p=>p.code);
  const noMeasuredPair=status==='extracted'&&!hasFeaturePair(plan);
  const available=noMeasuredPair?permitted.filter(a=>a!=='release'):permitted;
  return {...identity,actions:available,inventory,definition,subjectCodes,projection,noMeasuredPair};
 }catch(e){
  // Do not present stored values or allow release when an authority check
  // fails. Storage outages and transient failures are retryable, not stale.
  const statusCode=e.status??e.getStatus?.();
  if(![400,403,404,409,422].includes(statusCode)||e.code==='MEDIA_INGEST_SOURCE_UNAVAILABLE')throw e;
  return {...identity,status:'stale',definition,inventory:[],actions:permitted.filter(x=>['reject','revoke'].includes(x))};
 }
}

export function createFeatureFlow({studies,core,storage,readFeatureSource,mediaScopeKey,python}){
 const inFlight=new Map();
 function scoped(user,studyId,fn){
  return studies.withResearchStudyTransaction(user,studyId,'read',async(tx,study)=>{
   const scope={tenantId:study.tenantId,studyGroupId:study.studyGroupId,researchProjectId:study.executionProjectId};
   await setContext(tx,user,scope.studyGroupId,scope.researchProjectId);
   const actor=await core.authorize(tx,user,scope,studyId);
   const admin=isTenantAdmin(actor);
   return fn({tx,user,studyId,admin,scope,core,readFeatureSource,mediaScopeKey});
  });
 }
 function list(user,studyId,query={}){
  only(query,['requestKey']);if(query.requestKey!==undefined)validateMutation(query);
  return scoped(user,studyId,async ctx=>{
   const receipt=await operation(ctx,query.requestKey);
   const {protocolVersionId,visits,fixedPair,featureAssignment,fixedVariables}=await currentProtocol(ctx);
   const subjects=!featureAssignment||featureAssignment==='collector'?await availableSubjects(ctx,protocolVersionId,visits):[];
   const items=await records(ctx);
   const plans=[];
   for(const plan of items)plans.push(await present(ctx,plan,featureAssignment));
   return {studyId,accountId:user.accountId,protocolVersionId,visits,fixedPair,subjects,plans,receipt,
    ...(featureAssignment?{featureAssignment}:{}),...(fixedVariables?{fixedVariables}:{}),
    canSubmit:subjects.some(s=>s.slots.some(a=>s.slots.some(b=>a.code!==b.code&&a.modality===b.modality)))};
  });
 }
 async function execute(user,studyId,command){
  const {action,planId,version,requestKey}=command;
  const perform=async(ctx,prepared)=>{
   const saved=await operation(ctx,requestKey,command);
   if(saved)return;
   const plans=await records(ctx,planId,true);
   if(action==='submit'){
    const {frozen}=await collectFeatureSources(ctx,command,null,action);
    if(plans.some(p=>p.ownerId===user.accountId&&!['revoked','rejected'].includes(p.status)&&
       p.basisHash===frozen.basisHash&&requestHash(p.inventory)===requestHash(frozen.inventory)))conflict();
    await append(ctx,command,null,frozen);return;
   }
   const [plan]=plans;
   if(!plan)deny();
   if(plan.version!==version)stale();
   if(!actions(plan.status,user.accountId===plan.ownerId,ctx.admin).includes(action))deny();
   if(action==='reject'||action==='revoke'){
    await append(ctx,command,plan,{});return;
   }
   const current=await collectFeatureSources(ctx,plan,plan,action);
   const auditId=randomUUID();
   let delta;
   switch(action){
    case 'approve':delta=approval(plan,auditId);break;
    case 'extract':
     if(!prepared)return {keys:current.keys,plan};
     guard(plan.hash===prepared.hash);
     delta=prepared.delta;break;
    case 'release':delta=releaseFeatures(plan,auditId);break;
    case 'pair':{
     const projection=await projectReleased(ctx,plan);
     delta={sourceHash:projection.sourceHash,counts:projection.counts,complete:projection.complete};break;
    }
    default:deny();
   }
   await append(ctx,command,plan,delta,auditId);
  };
  const pending=await scoped(user,studyId,ctx=>perform(ctx));
  if(pending){
   const {plan,keys}=pending;
   const delta=await measureOriginals(plan,keys,storage,python);
   await scoped(user,studyId,ctx=>perform(ctx,{hash:plan.hash,delta}));
  }
 }
 async function command(user,studyId,input){
  const body=structuredClone(input);
  validateFeatureCommand(body);
  // Coalesce exact replays of long decodes only; every caller re-authorizes
  // before reading the receipt. PG locks cover other workers and late retries.
  const key=requestHash({studyId,user:user.accountId,tenant:user.tenantId,version:user.authVersion,body});
  const prior=inFlight.get(key);
  if(prior)await prior;
  else{
   const task=execute(user,studyId,body);
   inFlight.set(key,task);
   try{await task;}finally{inFlight.delete(key);}
  }
  return list(user,studyId,{requestKey:body.requestKey});
 }
 return {list,command};
}
