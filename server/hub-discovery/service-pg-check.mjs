// Invoke only inside the caller's existing rollback transaction after an approved
// schema installation. This module opens no connections and executes no DDL.
import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {createDiscoveryService} from './service.mjs';
export async function verifyDiscoveryPg({tx,tenantId,hubKey='lingshu-xinyu',admin,studyId}){
 let seq=0;const transact=async fn=>{const name='discovery_check_'+(++seq);await tx.$executeRawUnsafe('SAVEPOINT '+name);try{const r=await fn(tx);await tx.$executeRawUnsafe('RELEASE SAVEPOINT '+name);return r;}catch(e){await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT '+name);throw e;}};
 const api=createDiscoveryService({tenantId,transact}),id='synthetic-discovery-'+randomUUID(),payload={title:'明确合成机会 '+id,summary:'PG回滚事务合成验收',question:'合成问题',gap:'合成缺口',tags:['合成'],evidence:[{label:'合成核对凭证',url:'https://example.org/synthetic-only',accessedAt:new Date(Date.now()-1000).toISOString()}]},authorizationRef={confirmed:true,statement:'仅合成回滚验证',referenceUrl:'https://example.org/synthetic-authorization'};
 const first=await api.mutate(hubKey,'opportunities',id,admin,{expectedVersion:0,action:'save',payload});assert.equal(first.item.version,1);await assert.rejects(api.detail(hubKey,'opportunities',id),{status:404});
 await api.mutate(hubKey,'opportunities',id,admin,{expectedVersion:1,action:'publish',payload,authorizationRef});assert.equal((await api.detail(hubKey,'opportunities',id)).item.title,payload.title);
 await assert.rejects(api.mutate(hubKey,'opportunities',id,admin,{expectedVersion:1,action:'save',payload}),{status:409});await api.follow(hubKey,id,admin,{followed:true});assert((await api.list(hubKey,'opportunities',{q:id,followed:'true'},admin)).items.some(x=>x.id===id));
 await api.mutate(hubKey,'opportunities',id,admin,{expectedVersion:2,action:'withdraw',reason:'合成撤回'});await assert.rejects(api.detail(hubKey,'opportunities',id),{status:404});
 await assert.rejects(api.list(hubKey,'opportunities',{}, {...admin,authVersion:admin.authVersion-1},{admin:true}),{status:401});
 if(studyId){const p={title:'合成研究摘要 '+id,summary:'只披露本条白名单',tags:[],evidence:payload.evidence,researchType:'合成',status:'进行中',organization:'合成机构',contactUrl:''};await api.mutate(hubKey,'related-studies',id,admin,{expectedVersion:0,action:'publish',payload:p,studyId,authorizationRef});const detail=await api.detail(hubKey,'related-studies',id);assert(!Object.hasOwn(detail.item,'studyId'));assert(!JSON.stringify(detail).includes(studyId));}
 await api.detail(hubKey,'opportunities',id,admin,{admin:true});
 const [count]=await tx.$queryRaw`SELECT count(*)::integer AS n FROM rh_hub_discovery.audit WHERE tenant_id=${tenantId} AND hub_key=${hubKey} AND entry_id=${id}`;assert(count.n>=4);return{passed:true,id,auditCount:count.n,rollbackRequired:true};
}
