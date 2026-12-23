#!/usr/bin/env node
// Restricted operations only. Supply one reviewed case on stdin, never in argv.
import {createHash} from 'node:crypto';
import {readResearchRuntimeConfig} from '../server/research-runtime/config.mjs';
import {runtimeDependencies} from '../server/research-runtime/dependencies.mjs';
import {bindRuntimeTransactions,withDeploymentTransaction} from '../server/database/transactions.mjs';
import {registerStatement} from '../server/platform/provider-evidence.mjs';
import {withIdentityStore} from '../server/platform/auth-store.mjs';
import {previewHoldAdvance,applyHoldAdvance} from '../server/platform/hold-advance.mjs';
import {exact,validId} from '../server/platform/policy.mjs';
import {operatorIdFor} from '../server/platform/operator.mjs';

const check=ok=>{if(!ok)throw Error('UNVERIFIED');};
async function run(){
 check(process.argv.length===2&&!process.stdin.isTTY);
 process.stdin.setEncoding('utf8');
 let text='';
 for await(const chunk of process.stdin){
  text+=chunk;
  check(Buffer.byteLength(text)<2097152);
 }
 const input=JSON.parse(text);
 const {action,tenantId,id}=input;
 const config=readResearchRuntimeConfig(process.env);
 check(config.scope.allowedTenantIds.length===1&&!config.scope.controlPlaneEnabled&&
   config.scope.defaultTenantId===tenantId&&config.identity.tenantId===tenantId&&validId(id));
 const {load}=runtimeDependencies(config.core);
 const prisma=new (load('prisma/prisma.service','PrismaService'))();
 try{
  const db=bindRuntimeTransactions({prisma,expected:config.identity});
  const result=await withDeploymentTransaction(db,'direct',async tx=>{
   if(action==='register'){
    exact(input,['action','tenantId','id','reviewer','attestation','originalBase64','sourceDigest','statement']);
    const raw=Buffer.from(input.originalBase64,'base64');
    check(raw.length&&raw.toString('base64')===input.originalBase64&&
      createHash('sha256').update(raw).digest('hex')===input.sourceDigest);
    exact(input.statement,['provider','reference','createdAt','model','coverage','entries','disposition']);
    return registerStatement(tx,tenantId,{...input.statement,tenantId,id,sourceDigest:input.sourceDigest,
      reviewer:input.reviewer,attestation:input.attestation});
   }
   // Only retry recovery of an existing advance, never originate a new one.
   check(['preview_recovery','recover'].includes(action));
   exact(input,['action','tenantId','id','actorId','reason','key','fingerprint']);
   const {actorId,reason,key,fingerprint}=input;
   const scope=await withIdentityStore(process.env.HUB_PLATFORM_AUTH_DIR,d=>{
    const r=d.prepare('SELECT grants FROM identities WHERE active=1 AND account=?').get(actorId);
    return r&&JSON.parse(r.grants).find(g=>g.id===tenantId);
   },{write:false});
   check(scope&&scope.operatorId===operatorIdFor(tenantId,actorId));
   const ctx={...scope,tx,actorId,tenantId,id,body:{action:'recover',reason}};
   if(action==='preview_recovery')return previewHoldAdvance(ctx);
   return applyHoldAdvance({...ctx,body:{...ctx.body,key,fingerprint}});
  },{readOnly:action==='preview_recovery'});
  console.log(JSON.stringify(result));
 }finally{await Promise.all([prisma.app.$disconnect(),prisma.elevated.$disconnect()]);}
}
run().catch(()=>{console.error('未完成。请核对原单与原凭据，不要重复提交。');process.exitCode=1;});
