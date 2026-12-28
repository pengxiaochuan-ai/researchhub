import {assetDigest} from '../../scripts/research-assets-registration-contract.mjs';
import {catalogError} from '../../scripts/research-assets-catalog-contract.mjs';
import {assertReportQuestion,generateReportInterpretation} from './report-ai-generation.mjs';

const pending=Object.freeze({schema:'rh-report-qa-wait.v1',state:'pending'});
const unavailable=()=>{throw catalogError('REPORT_RESULT_UNAVAILABLE',503,'请核对上次生成用量。');};

// A short rendezvous for the current page, not a queue or a persistent answer store.
// Only the original generate call may reach the model. A missing result after a
// restart is inconclusive. The durable receipt remains authoritative for billing.
export function createReportJobs(reader,model,{waitMs=12000,retainMs=45000,capacity=64}={}){
 const jobs=new Map();
 async function wait(job){
  let timer;
  try{
   return await Promise.race([job.done,new Promise(resolve=>{timer=setTimeout(()=>resolve(false),waitMs);})]);
  }finally{clearTimeout(timer);}
 }
 function identity(user,id,version,input){
  assertReportQuestion(input);
  const {tenantId,accountId,authVersion,studyGroupId,researchProjectId}=user;
  return assetDigest([tenantId,accountId,authVersion,studyGroupId,researchProjectId,id,version,input.requestKey,input.question]);
 }
 async function result(user,id,v,input){
  const version=Number(v),key=identity(user,id,version,input);
  const job=jobs.get(key);
  // Expired, restarted and wrong-scope lookups are intentionally indistinguishable.
  // A missing ephemeral answer says nothing about the separate billing receipt.
  if(!job)throw catalogError('REPORT_RESULT_UNAVAILABLE',404,'上次解读已过期或不可用，请核对上次生成用量。');
  if(!await wait(job))return pending;
  if(job.failure)throw job.failure;
  // Never replay the original quotes. Rebuild and compare the full pack,
  // including both authorizations, identity, version, question and source.
  const current=await reader.search(user,{assetId:id,version,question:input.question});
  if(current.packHash!==job.packHash)throw catalogError('REPORT_AI_EVIDENCE_CHANGED',409,'报告或许可已变化，请重新核对。');
  return {...job.answer,evidence:current.evidence};
 }
 async function generate(user,id,v,input){
  const version=Number(v),key=identity(user,id,version,input);
  if(jobs.has(key))return result(user,id,v,input);
  if(jobs.size>=capacity)unavailable();
  const job={};
  jobs.set(key,job);
  // Do not retain the actor, question, evidence, or an unfiltered exception.
  const completed=generateReportInterpretation(reader,model,user,id,version,input,hash=>{job.packHash=hash;});
  job.done=completed.then(({evidence,...answer})=>{job.answer=answer;},e=>{
    job.failure=String(e?.code).startsWith('ASSET_CATALOG_')?catalogError(e.code.slice('ASSET_CATALOG_'.length),e.status,e.message)
     :catalogError('REPORT_RESULT_UNAVAILABLE',503,'请核对上次生成用量。');
   }).then(()=>{
    setTimeout(()=>jobs.delete(key),retainMs).unref();
    return true;
   });
  if(!await wait(job))return pending;
  return completed;
 }
 return {generate,result};
}
