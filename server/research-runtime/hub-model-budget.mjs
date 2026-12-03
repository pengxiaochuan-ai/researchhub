import {createHash} from 'node:crypto';

const fail=code=>{throw Object.assign(Error(code),{code,status:409});};
// Optional request ceiling, separate from daily product Token quotas. Peak,
// cache-miss prices were checked on the official CNY page on 2026-12-03.
const PRICE={version:'deepseek-v4-pro-cny-20261203',validUntil:'2026-12-04T13:00:00.000Z',input:9,output:27};
export function normalizeHubCostCap(value){
 if(value===undefined)return undefined;
 if(!Number.isSafeInteger(value)||value<1||value>500000)fail('HUB_MODEL_COST_INPUT');
 return value;
}
export function readHubModelBudget(payload){
 if(!Object.hasOwn(payload??{},'hubModelBudget'))return undefined;
 const b=payload.hubModelBudget;
 if(!b||b.schema!=='hub-model-budget.v1'||Object.keys(b).some(k=>!['schema','maxCostMicroCny'].includes(k))||b.maxCostMicroCny===undefined)fail('HUB_MODEL_BUDGET_INVALID');
 return normalizeHubCostCap(b.maxCostMicroCny);
}
export async function sealHubModelBudget(tx,user,job,input){
 const cap=normalizeHubCostCap(input?.maxCostMicroCny);
 if(job.idempotent===true){if(readHubModelBudget(job.payload)!==cap)fail('HUB_MODEL_BUDGET_CONFLICT');return;}
 if(cap===undefined)return;
 if(job.idempotent!==false||job.tenantId!==user.tenantId||job.accountId!==user.accountId)fail('HUB_MODEL_BUDGET_CONFLICT');
 const result=await tx.knowledgeChatJob.updateMany({where:{id:job.id,tenantId:user.tenantId,accountId:user.accountId,sessionId:job.sessionId,status:'queued',attempts:0},data:{payload:{...job.payload,hubModelBudget:{schema:'hub-model-budget.v1',maxCostMicroCny:cap}}}});
 if(result.count!==1)fail('HUB_MODEL_BUDGET_CONFLICT');
}
// createKnowledgeAccounting calls this after the tenant authorization lock and
// before protectAttempt, inside that same transaction. Survives reclaims/restarts.
export async function assertHubDispatchUnused(tx,turn){
 if(await tx.auditLog.findFirst({where:{tenantId:turn.user.tenantId,accountId:turn.user.accountId,action:'hub.token.attempt.started',meta:{path:['jobId'],equals:turn.jobId}},select:{id:true}}))fail('HUB_MODEL_ALREADY_DISPATCHED');
}
export function hubModelInputProof(messages,model,cap,now=new Date()){
 normalizeHubCostCap(cap);
 if(model?.provider!=='deepseek'||model.model!=='deepseek-v4-pro'||!Number.isSafeInteger(model.maxTokens)||model.maxTokens<1||model.maxTokens>384000)fail('HUB_MODEL_ROUTE_INVALID');
 if(!Array.isArray(messages)||messages.length!==2||messages[0]?.role!=='system'||messages[1]?.role!=='user'||messages.some(m=>typeof m.content!=='string'||Object.keys(m).some(k=>!['role','content'].includes(k))))fail('HUB_MODEL_INPUT_CHANGED');
 const bytes=Buffer.from(JSON.stringify(messages)),promptTokensUpper=2*bytes.length+4096,costUpperMicroCny=promptTokensUpper*PRICE.input+model.maxTokens*PRICE.output;
 if(cap!==undefined){if(!Number.isFinite(now.getTime())||now.getTime()>Date.parse(PRICE.validUntil))fail('HUB_MODEL_PRICE_EXPIRED');if(costUpperMicroCny>cap)fail('HUB_MODEL_COST_LIMIT');}
 return{schema:'hub-model-input.v1',provider:model.provider,model:model.model,inputBytes:bytes.length,inputHash:createHash('sha256').update(bytes).digest('hex'),promptTokensUpper,maxOutputTokens:model.maxTokens,pricePolicy:PRICE.version,priceValidUntil:PRICE.validUntil,costUpperMicroCny,maxCostMicroCny:cap??null};
}
