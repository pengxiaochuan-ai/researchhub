#!/bin/bash
set -euo pipefail
id="$(docker ps -q --filter label=com.docker.compose.project=researchhub-backend --filter label=com.docker.compose.service=researchhub-api)"
[[ "$id" =~ ^[0-9a-f]{12,64}$ ]] || { echo STOP_CONTAINER; exit 1; }
[[ "$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$id")" = 'a43c887c25c88b7132fec7d2da565d7c5224e6a3' ]] || { echo STOP_VERSION; exit 1; }
[[ "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/researchhub-platform"}}{{.Type}}:{{.RW}}{{end}}{{end}}' "$id")" = volume:true ]] || { echo STOP_VOLUME; exit 1; }
docker exec -i "$id" node --input-type=module - <<'HUB_NODE' 2>/dev/null | grep -E '^(PT_OK [a-zA-Z0-9+/=]{100,4096}|STOP_[A-Z0-9_]+)$'
import {createCipheriv} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {ledger,balances} from './server/platform/ledger.mjs'
import {listReconciliations} from './server/platform/resolution.mjs'
import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs'
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs'
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs'
import {operatorIdFor} from './server/platform/operator.mjs'
import {withIdentityStore} from './server/platform/auth-store.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {publicEncrypt,randomBytes,createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
const approved={"recipient": "-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAyslI9/68D1gIMpkL3WrJ\np6KjXUzY8/JNIbACN9BkvmSMNxTH7Awp2v+HUTCjWxfO9GNPp+6P0AqoyOm7T7BG\n9F2jxo1TgMJfDg1PQXTV0iVC1NwWcylP2G5ZFSeioH9NQu00pcFAw6iJCRQ+OOKT\n0RLD4EfLPF9MMVacxhX9xMJN+aMY0hCI7uTGGLiELSTEez8P8IlxPgqqU+zsYwlD\nc0idCoqiHz7Qs1QHf5M4MUvlOyJUdgk6HAPYtrLw+l5YQC0gH8zevaGcS/Cilbrb\nXd0IjDD+jJWx2tOVHwToWp5j8GK2DnZh/6d0Pzm8uKl642xAhpWmb7jkWbT6JgJC\nP4+gGl2nqRl+WflATSjfnYPJDRgChIqL6jI3eKBX8xt3uMhAlIA6sk/HfXboHF91\n3lYJm79W8o9YnMZkT9Wi6Tf4feGT4lVhPDIdhHHPMYw5lfn+HGWT3Jun2yaIPGxP\ng17k+jqQBwzy6v0SItfgibxKS6XllPt57MA7aSh1CpjTAgMBAAE=\n-----END PUBLIC KEY-----\n"}
const run='__PT_RUN__'
export async function runBatch({tx,tenantId,grant,actorId,expectedHash,run}){
 const {createHash,randomUUID}=await import('node:crypto');
 const {previewHoldAdvance,applyHoldAdvance}=await import('./server/platform/hold-advance.mjs');
 const {operatorIdFor}=await import('./server/platform/operator.mjs');
 const {ledger,balances}=await import('./server/platform/ledger.mjs');
 const {readAccountPolicy}=await import('./server/billing/account-quota.mjs');
 const {PROTECTED_EXPIRY}=await import('./server/billing/attempt-protection.mjs');
 const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code})};
 const sha=s=>createHash('sha256').update(s).digest('hex');
 const key=id=>sha(id).slice(0,12);
 const {operatorId,permissions,excludeAccountIds}=grant;
 check(grant.id===tenantId&&operatorIdFor(tenantId,actorId)===operatorId&&
  ['read','resolve','adjust'].every(p=>permissions.includes(p))&&excludeAccountIds.includes(operatorId)&&
  /^[a-f0-9]{64}$/.test(expectedHash),'BATCH_SCOPE');
 const actor=await tx.account.findFirst({where:{tenantId,id:operatorId,role:'platform_admin',isTenantAdmin:false,
  status:'active',tenant:{status:'active',slug:{not:'platform'}}},select:{id:true}});
 check(actor,'BATCH_OPERATOR');
 const receipt={tenantId,target:expectedHash,action:'hub.token.hold_batch'};
 const prior=await tx.auditLog.findMany({where:receipt,take:2});
 if(prior.length){
  check(prior.length===1&&prior[0].accountId===operatorId&&prior[0].meta.actorId===actorId&&
   prior[0].meta.result?.items?.length===7,'BATCH_RECEIPT');
  return {...prior[0].meta.result,replay:true};
 }
 const pending={tenantId,OR:[{status:'reconciliation_required'},{status:'active',expiresAt:PROTECTED_EXPIRY}]};
 const list=()=>tx.tokenQuotaReservation.findMany({where:pending,orderBy:[{createdAt:'asc'},{id:'asc'}],take:8});
 const rows=await list();
 const summary=rows.map(r=>[key(r.id),r.createdAt.toISOString(),String(r.reservedTokens)]);
 check(rows.length===7&&sha(JSON.stringify(summary))===expectedHash,'BATCH_MISMATCH');
 const stringify=v=>JSON.stringify(v,(_,x)=>typeof x==='bigint'?String(x):x);
 const ids=[...new Set(rows.map(r=>r.accountId))];
 const owners=ids.map(key);
 check(new Set(owners).size===ids.length&&!ids.some(id=>excludeAccountIds.includes(id)),'BATCH_OWNER');
 const snapshot=async()=>{
  const t=await ledger(tx,tenantId);
  check(!t.invalid,'BATCH_LEDGER');
  const tenant=balances(t);
  const accounts=[];
  for(const accountId of ids){
   const account=await tx.account.findFirst({where:{tenantId,id:accountId,status:'active'},select:{id:true}});
   check(account,'BATCH_OWNER_INACTIVE');
   const p=await readAccountPolicy(tx,tenantId,accountId);
   const where={tenantId,accountId};
   const sum=async(model,field,filter={})=>BigInt((await tx[model].aggregate({
    where:{...where,...filter},_sum:{[field]:true}
   }))._sum[field]??0);
   const assigned=await sum('tokenQuotaGrant','deltaTokens');
   const held=await sum('tokenQuotaReservation','reservedTokens',{OR:[{status:'reconciliation_required'},
    {status:'active',expiresAt:{gt:new Date()}}]});
   const used=await sum('usageRecord','totalTokens',{usedMock:false});
   const limited=assigned>0n||p.explicit_total;
   const remaining=BigInt(tenant.remaining);
   const free=assigned-held-used;
   const effective=!limited||free>remaining?remaining:free<0n?0n:free;
   accounts.push({assigned,held,used,limited,effective:String(effective),daily:p.daily_limit,version:p.version});
  }
  const others=await tx.tokenQuotaGrant.count({where:{tenantId,accountId:{not:null,notIn:ids}}});
  return {tenant,accounts,others};
 };
 const a=await snapshot();
 let total=0n,accountTotal=0n;
 const ownerTotals=ids.map(()=>0n),counts=ids.map(()=>0);
 const items=[];
 for(const row of rows){
  const i=ids.indexOf(row.accountId);
  const ctx={tx,tenantId,actorId,operatorId,permissions,excludeAccountIds,id:row.id,
   body:{action:'advance',reason:'历史异常预留专项临时补足，原单核销后按原额度冲回。'}};
  const p=await previewHoldAdvance(ctx);
  check(p.amount===String(row.reservedTokens)&&p.accountLimited===a.accounts[i].limited,'BATCH_PREVIEW');
  const res=await applyHoldAdvance({...ctx,body:{...ctx.body,key:randomUUID(),fingerprint:p.fingerprint}});
  check(res.status==='completed'&&res.amount===p.amount&&res.accountLimited===p.accountLimited,'BATCH_CONFIRM');
  total+=row.reservedTokens;ownerTotals[i]+=row.reservedTokens;counts[i]++;
  if(p.accountLimited)accountTotal+=row.reservedTokens;
  items.push({key:key(row.id),time:row.createdAt.toISOString(),amount:p.amount,accountLimited:p.accountLimited,owner:owners[i]});
 }
 const b=await snapshot();
 const before=a.tenant,after=b.tenant;
 check(stringify(rows)===stringify(await list())&&a.others===b.others,'BATCH_PROTECTED');
 check(BigInt(after.allocated)-BigInt(before.allocated)===total&&
  BigInt(after.assigned)-BigInt(before.assigned)===accountTotal&&
  ['active','reserved','pending','pendingCount','used'].every(f=>after[f]===before[f]),'BATCH_TOTAL');
 const accounts=a.accounts.map((x,i)=>{
  const y=b.accounts[i];
  check(x.limited===y.limited&&x.daily===y.daily&&x.held===y.held&&x.used===y.used&&
   y.assigned-x.assigned===(x.limited?ownerTotals[i]:0n)&&
   y.version-x.version===(x.limited?counts[i]:0),'BATCH_ACCOUNT');
  return {owner:owners[i],limited:x.limited,before:x.effective,after:y.effective,amount:String(ownerTotals[i])};
 });
 for(const item of items){
  const a=accounts.find(x=>x.owner===item.owner);
  item.accountBefore=a.before;item.accountAfter=a.after;
 }
 const result={replay:false,before,after,amount:String(total),accountAmount:String(accountTotal),items,accounts};
 await tx.auditLog.create({data:{...receipt,accountId:operatorId,meta:{actorId,run:String(run),executedBy:'github:jerryshichina',authorization:'approved-original-holds-only',result}}});
 return result;
}

const hash=x=>createHash('sha256').update(x).digest('hex')
const dir='/var/lib/researchhub-platform',file=dir+'/platform-auth.sqlite'
let stage='ENV',prisma
try{
 assert.equal(process.env.HUB_PLATFORM_AUTH_DIR,dir)
 assert(process.getuid()>0)
 const ds=fs.lstatSync(dir)
 assert(ds.isDirectory()&&ds.uid===process.getuid()&&(ds.mode&511)===448)
 fs.accessSync(dir,fs.constants.W_OK)
 assert.equal(typeof DatabaseSync,'function')
 const cfg=readResearchRuntimeConfig(process.env),tid=cfg.identity.tenantId
 assert.equal(hash(tid),'c4831135a7d6fce15d0ddd60ae56d41afd423449fe7f503b3d0a62dd94997b33')
 assert(cfg.identity.tenantId===tid&&cfg.scope.defaultTenantId===tid&&cfg.identity.database==='researchhub'&&!cfg.scope.controlPlaneEnabled&&cfg.scope.allowedTenantIds.length===1)
 const {load}=runtimeDependencies(cfg.core)
 prisma=new (load('prisma/prisma.service','PrismaService'))()
 const db=bindRuntimeTransactions({prisma,expected:cfg.identity})
 const read=fn=>withDeploymentTransaction(db,'direct',fn,{readOnly:true})
stage='AUTHORITY'
 const expectedHash='41e52220ca59ceeed3048b17fa086f65545081e27d4c8550ebd479e691bce1ff'
 const authority=async()=>{
  const admin=await withIdentityStore(dir,d=>d.prepare('SELECT account,grants FROM identities WHERE active=1').all(),{write:false})
  assert.equal(admin.length,1)
  const actorId=admin[0].account
  assert.equal(hash(actorId),'78df2d664f6ca75a55ac51df064176767bafd09c4afc33c4bf9ef2dba1ec1cb1')
  const grant=JSON.parse(admin[0].grants).find(g=>g.id===tid)
  assert.equal(grant.excludeAccountIds.length,2)
  assert.equal(grant.operatorId,operatorIdFor(tid,actorId))
  for(const p of ['read','adjust','resolve'])assert(grant.permissions.includes(p))
  return {actorId,grant}
 }
 const scope=await authority()
 const status=await withIdentityStore(dir,d=>{
  const account=scope.actorId,now=Date.now()
  const count=(query,...params)=>d.prepare('SELECT count(*) AS n FROM '+query).get(account,...params).n
  return {active:count('identities WHERE account=? AND active=1')===1,
   rotations:count("audit WHERE account=? AND event IN ('rotate','revoke')"),
   recentDenied:count("audit WHERE account=? AND event='login_denied' AND at>?",now-1800000),
   recentLogin:count("audit WHERE account=? AND event='login' AND at>?",now-1800000),
   window:count("attempts WHERE account=? AND started>?",now-300000),
   at:new Date(now).toISOString()}
 },{write:false})
 const check=async tx=>{
  const {operatorId,excludeAccountIds,permissions}=scope.grant
  const ctx={tx,tenantId:tid,operatorId,excludeAccountIds,permissions,actorId:scope.actorId}
  const queue=await listReconciliations({...ctx,query:{review:'advanced'}})
  const missing=await listReconciliations({...ctx,query:{review:'missing'}})
  assert.equal(queue.total,7)
  assert.equal(missing.total,7)
  assert(queue.items.every(i=>!i.canSettle&&!i.canRelease&&i.provider.advance===i.reserved))
  const where={tenantId:tid,action:'hub.token.hold_advanced',target:{in:queue.items.map(i=>i.id)},accountId:operatorId}
  assert.equal(await tx.auditLog.count({where}),7)
  const replay=await runBatch({tx,tenantId:tid,...scope,expectedHash,run})
  assert.equal(replay.replay,true)
  const native=balances(await ledger(tx,tid))
  assert.deepEqual(native,replay.after)
  return {native,queue:queue.total,missing:missing.total,replay:replay.replay,states:queue.items.map(i=>i.provider.state)}
 }
 stage='EXECUTION'
 const result=await withDeploymentTransaction(db,'direct',async tx=>{
  await load('common/worker-publication','lockAuthorizationMutation')(tx,tid,{includeOfficial:true})
  for(const lock of ['wp01:tenant:'+tid,'aisci-token-quota:'+tid])await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',lock)
  assert.deepEqual(await authority(),scope)
  const ctx={tx,tenantId:tid,...scope.grant,actorId:scope.actorId,query:{}}
  if(!await tx.auditLog.count({where:{tenantId:tid,action:'hub.token.hold_batch',target:expectedHash}})){
   const before=await listReconciliations(ctx)
   assert.equal(before.total,7)
   assert(before.items.every(i=>!i.canRelease&&!i.canSettle&&i.provider.advance==='0'&&['unknown','partial','conflict'].includes(i.provider.state)))
  }
  const batch=await runBatch({tx,tenantId:tid,...scope,expectedHash,run})
  stage='CHECK'
  const verification=await check(tx)
  assert.deepEqual(await authority(),scope)
  return {batch,verification}
 })
 stage='READBACK'
 try{result.readback=await read(check)}catch{result.readback=null}
 result.auth=status
 result.at=new Date().toISOString()

 const key=randomBytes(32),iv=randomBytes(12)
 const cipher=createCipheriv('aes-256-gcm',key,iv)
 const enc=Buffer.concat([cipher.update(gzipSync(JSON.stringify(result))),cipher.final()])
 const keyBox=publicEncrypt({key:approved.recipient,oaepHash:'sha256'},key)
 console.log('PT_OK '+Buffer.concat([keyBox,iv,cipher.getAuthTag(),enc]).toString('base64'))
}catch(e){
 console.log('STOP_'+stage+'_'+(/^[A-Z0-9_]{1,45}$/.test(e.code||'')?e.code:'CHECK'))
 process.exitCode=1
}finally{if(prisma)await Promise.all([prisma.app.$disconnect(),prisma.elevated.$disconnect()])}

HUB_NODE
