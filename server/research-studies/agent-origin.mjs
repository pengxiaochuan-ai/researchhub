import {createCipheriv,createDecipheriv,randomBytes,hkdfSync} from 'node:crypto';
import {normalizeIntent,only,researchError,isTenantAdmin,requestHash} from './contract.mjs';
import {setContext} from './repository.mjs';

const hubKey='lingshu-xinyu';
const changed=()=>{throw researchError(409,'RESEARCH_AGENT_ORIGIN_CHANGED','无法核对原回答的版本或使用权限。已保留当前输入，请回到岐研 AI 重新核对。');};
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
const purposes=['project','plan'];
function validate(ref){
 only(ref,['purpose','studyGroupId','researchProjectId','sessionId','messageId','version']);
 if(!purposes.includes(ref.purpose)||![ref.studyGroupId,ref.researchProjectId,ref.sessionId,ref.messageId].every(validId)||typeof ref.version!=='string'||!/^[a-f0-9]{64}$/.test(ref.version))changed();
}

async function authorized(tx,user,ref){
 const {studyGroupId,researchProjectId}=ref;
 const {tenantId,accountId}=user;
 await setContext(tx,user,studyGroupId,researchProjectId);
 const project=await tx.researchProject.findFirst({where:{id:researchProjectId,tenantId,studyGroupId,status:'active',studyGroup:{tenantId,status:'active'}},select:{id:true}});
 if(!project)changed();
 if(!isTenantAdmin(user)){
  const [group,member]=await Promise.all([
   tx.studyGroupMembership.findFirst({where:{tenantId,studyGroupId,accountId,status:'active',role:{tenantId,status:'active'}},include:{role:true}}),
   tx.researchProjectMembership.findFirst({where:{tenantId,studyGroupId,researchProjectId,accountId,status:'active'},select:{id:true}})
  ]);
  const role=group?.role,permits=(list,key)=>Array.isArray(list)&&(list.includes('*')||list.includes(key));
  if(!member||!permits(role?.menuPermissions,'knowledge')||!permits(role?.menuPermissions,'workbench')||!permits(role?.buttonPermissions,'chat.use'))changed();
 }
 return {...user,studyGroupId,researchProjectId};
}

// An encrypted locator is neither a capability nor a snapshot. The underlying
// answer is authorized anew on entry and inside the transaction that saves it.
export function createAgentOrigin({secret,readResult,now=Date.now}){
 const key=hkdfSync('sha256',secret,'','researchhub:research-result-handoff:v1',32);
 const binding=(u,saved)=>Buffer.from(JSON.stringify([u.tenantId,u.accountId,saved?'saved-project':u.authVersion]));
 function encode(user,ref,saved=false){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(binding(user,saved));
  const data=Buffer.concat([cipher.update(JSON.stringify({ref,until:saved?null:now()+45*60_000})),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64url');
 }
 function decode(user,token,saved=false){
  try{
   if(typeof token!=='string'||!/^[\w-]{64,2048}$/.test(token))changed();
   const raw=Buffer.from(token,'base64url');
   if(raw.toString('base64url')!==token)changed();
   const cipher=createDecipheriv('aes-256-gcm',key,raw.subarray(0,12));
   cipher.setAAD(binding(user,saved));cipher.setAuthTag(raw.subarray(12,28));
   const {ref,until}=JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)),cipher.final()]).toString('utf8'));
   if(saved?until!==null:!Number.isSafeInteger(until)||until<=now())changed();
   validate(ref);return ref;
  }catch{changed();}
 }
 async function current(tx,user,ref){
  const principal=await authorized(tx,user,ref);
  let answer;
  try{answer=await readResult(principal,{sessionId:ref.sessionId,messageId:ref.messageId,purpose:ref.purpose},tx);}
  catch(err){if(err?.code?.startsWith?.('P20'))throw err;changed();}
  if(!answer||answer.version!==ref.version||!Array.isArray(answer.sources)||!answer.sources.length||answer.hubKey&&answer.hubKey!==hubKey)changed();
  return answer;
 }
 return {
  async issue(tx,user,ref){
   validate(ref);
   await current(tx,user,ref);
   return {token:encode(user,ref)};
  },
  async savedProject(tx,user,{proof,locator}){
   try{
    const ref=decode(user,locator,true);
    if(ref.purpose!=='project'||requestHash(ref)!==proof.originHash||ref.version!==proof.version)changed();
    const answer=await current(tx,user,ref);
    return {...proof,titles:answer.sources.map(s=>s.title).filter(Boolean).slice(0,10)};
   }catch(err){
    if(err?.code!=='RESEARCH_AGENT_ORIGIN_CHANGED')throw err;
    return {...proof,unavailable:true};
   }finally{await setContext(tx,user);}
  },
  async project(tx,user,token,{save=false}={}){
   const ref=decode(user,token);
   if(ref.purpose!=='project')changed();
   const answer=await current(tx,user,ref);
   await setContext(tx,user);
   const pico=Object.fromEntries(['p','i','c','o'].map(k=>[k,typeof answer.pico?.[k]==='string'?answer.pico[k]:'']));
   const title=String(answer.topic||answer.question||'').trim().slice(0,300);
   const values=normalizeIntent({title,question:answer.question??'',hubKey,pico});
   const sourceAgentResult={originHash:requestHash(ref),version:ref.version,count:answer.sources.length,hubKey};
   return {values,sourceAgentResult,...save&&{locator:encode(user,ref,true)},titles:answer.sources.map(s=>s.title).filter(t=>typeof t==='string'&&t.trim()).slice(0,10)};
  },
  async plan(tx,user,token){
   const ref=decode(user,token);
   if(ref.purpose!=='plan'||ref.studyGroupId!==user.studyGroupId||ref.researchProjectId!==user.researchProjectId)changed();
   const answer=await current(tx,user,ref);
   return {sources:answer.sources,originHash:requestHash(ref),version:ref.version};
  },
 };
}
