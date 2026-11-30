import {researchError,only,requestHash} from './contract.mjs';
import {payloadInput,sourcesValid} from '../hub-discovery/contract.mjs';
const unavailable=()=>{throw researchError(503,'RESEARCH_OPPORTUNITY_ORIGIN_UNAVAILABLE','研究机会来源暂时无法保存，请稍后重新核对；尚未创建课题。');};
const invalid=()=>{throw researchError(400,'RESEARCH_OPPORTUNITY_REFERENCE_INVALID','研究机会来源链接无效，请从机会详情重新进入。');};
export function readOpportunityReference(value){only(value,['hubKey','opportunityId','version']);if(typeof value.hubKey!=='string'||!/^[a-z0-9-]{1,64}$/.test(value.hubKey)||typeof value.opportunityId!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(value.opportunityId)||!Number.isSafeInteger(value.version)||value.version<1)invalid();return{hubKey:value.hubKey,opportunityId:value.opportunityId,version:value.version};}
export async function captureOpportunityOrigin(tx,user,value,intentHubKey,{now=()=>new Date()}={}){
 const ref=readOpportunityReference(value);if(ref.hubKey!==intentHubKey)throw researchError(400,'RESEARCH_OPPORTUNITY_HUB_MISMATCH','课题领域与研究机会来源不一致，请重新核对。');
 const [installed]=await tx.$queryRaw`SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='rh_research' AND table_name='project_intent' AND column_name='opportunity_origin' AND data_type='jsonb') AND to_regclass('rh_hub_discovery.entry') IS NOT NULL AS ready`;if(!installed?.ready)unavailable();
 await tx.$executeRaw`SELECT set_config('app.hub_key',${ref.hubKey},true)`;
 // Match discovery publication/withdrawal locking without demanding UPDATE on
 // a published entry from an ordinary research account.
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${user.tenantId+':'+ref.hubKey+':opportunities:'+ref.opportunityId},0))`;
 const hubs=await tx.$queryRaw`SELECT h.name FROM rh_hub.hub h JOIN public.tenant t ON t.id=h.tenant_id WHERE h.tenant_id=${user.tenantId} AND h.hub_key=${ref.hubKey} AND h.status='active' AND t.status='active'`;
 const rows=await tx.$queryRaw`SELECT id,version,payload,publication_status,authorization_ref FROM rh_hub_discovery.entry WHERE tenant_id=${user.tenantId} AND hub_key=${ref.hubKey} AND kind='opportunities' AND id=${ref.opportunityId}`;
 const row=rows[0],date=now();if(!hubs.length||!row||row.publication_status!=='published'||row.authorization_ref?.confirmed!==true)throw researchError(409,'RESEARCH_OPPORTUNITY_UNAVAILABLE','原研究机会已撤回或当前不可用，请回到机会页重新核对。');
 if(row.version!==ref.version)throw researchError(409,'RESEARCH_OPPORTUNITY_VERSION_CHANGED','研究机会已有新版本，请重新核对后创建课题。');
 let payload;try{payload=payloadInput('opportunities',row.payload);}catch{unavailable();}
 if(!sourcesValid(payload,date))throw researchError(409,'RESEARCH_OPPORTUNITY_EVIDENCE_EXPIRED','原研究机会的来源已失效，请重新核对。');
 const snapshot={schema:'research-opportunity-origin.v1',hubKey:ref.hubKey,hubName:hubs[0].name,opportunityId:ref.opportunityId,version:row.version,title:payload.title,question:payload.question,summary:payload.summary,gap:payload.gap,tags:payload.tags,evidence:payload.evidence,capturedAt:date.toISOString()};
 return{...snapshot,snapshotHash:requestHash(snapshot)};
}
