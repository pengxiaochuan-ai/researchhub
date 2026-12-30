import {methodsBase} from './formal-methods-session.js';

const decisions=['approved','returned'];
const unavailable=()=>Object.assign(Error('审核内容已变化或已过期，请重新核对。'),{unavailable:true});
export function readAssignment(value,route){
 if(value?.studyId!==route.studyId||value.runId!==route.runId||value.assignmentId!==route.reviewAssignment||
    typeof value.studyTitle!=='string'||!value.studyTitle.trim()||typeof value.contentMd!=='string'||!value.contentMd.trim()||
    typeof value.digest!=='string'||!/^[a-f0-9]{64}$/.test(value.digest)||
    typeof value.expiresAt!=='string'||!(Date.parse(value.expiresAt)>Date.now())||
    !(value.kind==='run'&&value.artifactId===null||value.kind==='report'&&typeof value.artifactId==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value.artifactId))||
    !(value.status==='pending'&&value.decision===null||['signed','applied'].includes(value.status)&&decisions.includes(value.decision)))throw unavailable();
 return value;
}
export function createAssignmentClient({route,actor,current,request}){
 const path=methodsBase(route.studyId)+'/review-assignments',assignmentId=route.reviewAssignment;
 let record=null,busy=false;
 async function identity(){
  const me=await request('/auth/me'),live=current();
  if(!actor?.authenticated||!actor.id||!Number.isSafeInteger(actor.authVersion)||actor.authVersion<0||
     !live?.authenticated||live.id!==actor.id||live.authVersion!==actor.authVersion||
     me?.accountId!==actor.id||me.authVersion!==actor.authVersion)throw Object.assign(Error('登录身份已变化，请重新进入审核。'),{identityLost:true});
 }
 const post=body=>request(path,{method:'POST',body});
 async function perform(command){
  if(busy)throw Error('正在核对审核状态。');
  busy=true;
  const prior=record;record=null;
  try{
   await identity();
   if(command)readAssignment(prior,route);
   let value;
   if(command){
    try{value=await post(command);}
    catch(error){
     if(!error.unknown&&error.status!==409)throw error;
     // A lost signature response must never trigger an automatic second signature.
     await identity();
    }
   }
   value??=await post({action:'inspect',assignmentId});
   await identity();
   const result=readAssignment(value,route);
   if(prior&&['digest','artifactId','kind','contentMd'].some(key=>result[key]!==prior[key]))throw unavailable();
   record=result;
   return result;
  }finally{busy=false;}
 }
 return {
  inspect:()=>perform(),
  async sign(decision,opinion){
   if(record?.status!=='pending'||!decisions.includes(decision)||typeof opinion!=='string'||!opinion.trim()||opinion.length>1000)throw unavailable();
   return perform({action:'sign',assignmentId,digest:record.digest,decision,comment:opinion.trim(),requestKey:crypto.randomUUID()});
  }
 };
}
