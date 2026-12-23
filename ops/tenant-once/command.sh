#!/bin/bash
set -euo pipefail
id="$(docker ps -q --filter label=com.docker.compose.project=researchhub-backend --filter label=com.docker.compose.service=researchhub-api)"
[[ "$id" =~ ^[0-9a-f]{12,64}$ ]] || { echo STOP_CONTAINER; exit 1; }
[[ "$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$id")" = 'd6b8c2c5f31e0a55ea299b5e660fb461b5d119fa' ]] || { echo STOP_VERSION; exit 1; }
[[ "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/researchhub-platform"}}{{.Type}}:{{.RW}}{{end}}{{end}}' "$id")" = volume:true ]] || { echo STOP_VOLUME; exit 1; }
docker exec -i "$id" node --input-type=module - <<'HUB_NODE' 2>/dev/null | grep -E '^(PT_OK [a-zA-Z0-9+/=]{100,4096}|STOP_[A-Z0-9_]+)$'
import {createCipheriv} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {ledger,balances} from './server/platform/ledger.mjs'
import {listReconciliations} from './server/platform/resolution.mjs'
import {inspectHubUsage} from './server/billing/service.mjs'
const approved={"recipient": "-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA135S0filRW+tmxPiZFSO\n4cBzq/QQmO3uHza3B/P/TqdbN0Cv+iAwyVZfw4lm7jlLuTB74HBXosdr4rCRPkfM\nIXQvHLPk/OaE0yqfiXgBgh/8LvCUKtzY9fKBHwyo+805+Ok1A8vpLEPBH+dtpL1K\nnimkDL/cAPyprEpglba/2lazAuebFiKL/hO56/yMl6NdjCQWN7zXta0JbR2UU3tf\nP9Z+IJzCSt0itbWJ6I5its2mOR/6bENvCrt7D1+UMZw535KmCttLv04/lCpynhxh\niL55C8dRUfHsWtTp9iAKiHxB1Fwv+qGQbJXCS1ww8Qoiu5hXCGdnV2/5eQMpkZsL\nsis1MCZadxCcQ++bAAUEiIysu6te1rpGcvf5cvJIE+eZW8e2q06TateLy7m38EqC\nrGGJosTDJrIXfa1h4n8Ehzj8qB9epe0TuG0phW1fe1N3T+wTL40bK+EPJi6L4oA6\npLXVQC6tSw5P3fz/lPY0UIisqPza9i3CcZKpzXB4aTVZAgMBAAE=\n-----END PUBLIC KEY-----\n"}
const run='__PT_RUN__'
import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs'
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs'
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs'
import {operatorIdFor} from './server/platform/operator.mjs'
import {withIdentityStore} from './server/platform/auth-store.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
async function rename(tx,tid,run,lock){
 const slug=tid,prior='本机知识体验合成租户',name='灵枢心域',op='hub.display-name.20261223.v1'
 await lock(tx,tid,{includeOfficial:true})
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'wp01:tenant:'+tid},0))`
 const fields={id:true,slug:true,status:true,name:true,quotaSeats:true,quotaStudyGroups:true}
 const where={id:tid,slug,status:'active'}
 const old=await tx.tenant.findFirst({where,select:fields})
 assert(old)
 const audit={tenantId:tid,action:'update_tenant',target:slug,meta:{path:['operation'],equals:op}}
 const count=await tx.auditLog.count({where:audit})
 if(old.name===name){assert.equal(count,1);return {changed:false,audits:count}}
 assert.equal(count,0)
 assert.equal(old.name,prior)
 const r=await tx.tenant.updateMany({where:{...where,name:prior},data:{name}})
 assert.equal(r.count,1)
 await tx.auditLog.create({data:{tenantId:tid,action:audit.action,target:slug,meta:{name,previousName:prior,operation:op,actor:'github:jerryshichina',run,reason:'用户指定生产租户显示名称'}}})
 assert.deepEqual(await tx.tenant.findFirst({where,select:fields}),{...old,name})
 const audits=await tx.auditLog.count({where:audit})
 assert.equal(audits,1)
 return {changed:true,audits}
}

import {publicEncrypt,randomBytes,createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'

const tid='rh-kb-local-b0e2af9d-tenant'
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
 const cfg=readResearchRuntimeConfig(process.env)
 assert(cfg.identity.tenantId===tid&&cfg.scope.defaultTenantId===tid&&cfg.identity.database==='researchhub'&&!cfg.scope.controlPlaneEnabled&&cfg.scope.allowedTenantIds.length===1)
 const {load}=runtimeDependencies(cfg.core)
 prisma=new (load('prisma/prisma.service','PrismaService'))()
 const db=bindRuntimeTransactions({prisma,expected:cfg.identity})
 const read=fn=>withDeploymentTransaction(db,'direct',fn,{readOnly:true})
 stage='AGGREGATE'
 const snapshot=()=>read(async tx=>{
  const a=new Map(),r={grants:0,usages:0,reservations:0,pendingCount:0,allocated:0,assigned:0,active:0,pending:0,used:0}
  const row=id=>{if(!a.has(id)) a.set(id,{given:0,held:0,used:0});return a.get(id)}
  const rows=await tx.$queryRaw`
   SELECT "accountId", 'quota' tag, sum("deltaTokens")::bigint n, count(*) c, count(*) allc FROM public.token_quota_grant WHERE "tenantId"=${tid} GROUP BY 1
   UNION ALL SELECT "accountId",'use', sum("totalTokens")::bigint,count(*),count(*) FROM public.usage_record WHERE "tenantId"=${tid} AND "usedMock"=false GROUP BY 1
   UNION ALL SELECT "accountId", CASE WHEN status='reconciliation_required' OR (status='active' AND "expiresAt"='9999-12-31 00:00:00+00'::timestamptz) THEN 'pending'
    WHEN status='active' AND "expiresAt">statement_timestamp() THEN 'active' ELSE 'other' END, sum("reservedTokens")::bigint,count(*) FILTER (WHERE NOT "usedMock"),count(*)
    FROM public.token_quota_reservation WHERE "tenantId"=${tid} GROUP BY 1,2`
  for(const {accountId:id,tag,n,c,allc} of rows){
   const x=Number(n),y=Number(c)
   assert(Number.isSafeInteger(x)&&x>=0)
   if(tag==='quota'){
    r.grants+=y
    if(id===null)r.allocated+=x
    else {r.assigned+=x;row(id).given+=x}
   }else if(tag==='use'){r.usages+=y;r.used+=x;row(id).used+=x}
   else {r.reservations+=y;if(tag==='other')continue
    r[tag]+=x;row(id).held+=x
    if(tag==='pending')r.pendingCount+=Number(allc)
   }
  }
  const protectedAmount=Array.from(a.values()).reduce((v,b)=>v+Math.max(0,b.given-b.held-b.used),0)
  r.reserved=r.active+r.pending
  const net=r.allocated-r.used-r.reserved
  r.remaining=Math.max(0,net);r.overused=Math.max(0,-net)
  r.distributable=Math.max(0,r.allocated-r.assigned)
  r.reclaimable=Math.max(0,Math.min(r.distributable,net-protectedAmount))
  assert(Object.values(r).every(Number.isSafeInteger))
  return r
 })
 const before=await snapshot()
stage='RENAME'
 const mutation=await withDeploymentTransaction(db,'direct',tx=>rename(tx,tid,run,load('common/worker-publication','lockAuthorizationMutation')))
 stage='RECHECK'
 const t=await read(tx=>tx.tenant.findFirst({where:{id:tid,slug:tid,status:'active'},select:{name:true}}))
 assert.equal(t?.name,'灵枢心域')
 stage='SCOPE'
 const admin=await withIdentityStore(dir,d=>d.prepare('SELECT account,grants FROM identities WHERE active=1').all(),{write:false})
 assert.equal(admin.length,1)
 const actorId=admin[0].account
 const grant=JSON.parse(admin[0].grants).find(g=>g.id===tid)
 assert(grant.permissions.includes('read')&&grant.permissions.includes('resolve'))
 const {operatorId,excludeAccountIds}=grant
 assert(operatorId===operatorIdFor(tid,actorId)&&excludeAccountIds.includes(operatorId)&&excludeAccountIds.length>=2)
 stage='REVIEWS'
 const reports=await read(async tx=>{
  const ctx={tx,tenantId:tid,actorId,operatorId,excludeAccountIds}
  const {items,total}=await listReconciliations(ctx)
  assert.equal(items.length,total)
  const rows=[]
  for(const i of items){
   const d=await inspectHubUsage(tx,{tenantId:tid},i.id,{withName:false})
   const r=d.row
   const key=hash(i.id).slice(0,12)
   const events=await tx.auditLog.findMany({where:{tenantId:tid,accountId:r.accountId,meta:{path:['reservationId'],equals:i.id}},select:{action:true,createdAt:true,meta:true},orderBy:{createdAt:'asc'}})
   const hold=events.find(e=>e.action==='token_quota_reconciliation_required')
   const m=hold?.meta
   const raw=String(m?.reason||'')
   let info={}
   try{info=JSON.parse(raw.slice(raw.indexOf('{')))}catch{}
   const report=r.requestKey.startsWith('report-qa:')
   const chat=r.requestKey.startsWith('chat:')
   const statuses=d.events.map(e=>e.meta?.httpStatus).filter(Number.isInteger)
   const job=chat?await tx.knowledgeChatJob.findFirst({where:{tenantId:tid,accountId:r.accountId,requestKey:r.requestKey.split(':').at(-1)},select:{status:true,sessionId:true,assistantMessageId:true}}):null
   const hasUsage=job?.assistantMessageId?await tx.usageRecord.count({where:{tenantId:tid,accountId:r.accountId,sessionId:job.sessionId,messageId:job.assistantMessageId}}):null
   const count=s=>d.events.filter(e=>e.action==='hub.token.'+s).length
   const isUnknown=/超时|timeout|timed out|abort/i.test(raw)?'timeout-or-abort':/断开|网络|网络异常|fetch failed/i.test(raw)?'transport':/未知|未返回|缺失|不完整|unknown/i.test(raw)?'missing':null
   rows.push({key,ts:i.time,n:Number(i.reserved),type:report?'report':chat?'chat':'other',status:r.status,ownerBlocked:excludeAccountIds.includes(r.accountId),release:i.canRelease,settle:i.canSettle,hold:!!hold,known:r.actualTokens!=null,live:d.live,partial:m?.partialUsage?.length??null,
    attempts:count('attempt.started'),done:count('attempt.completed'),unknown:count('attempt.unknown'),sealed:count('execution.sealed'),conflict:count('execution.inconsistent'),http:Number.isInteger(info?.httpStatus)?info.httpStatus:statuses,stage:['dispatch','preflight','headers','body'].includes(info?.stage)?info.stage:null,reason:isUnknown,
    job:job?.status??null,hasUsage,matching:!!d.usage,elapsed:hold?hold.createdAt-r.createdAt:null,providerMs:Number.isInteger(info?.providerMs)?info.providerMs:null,model:/^deepseek-[a-z0-9.\-]{1,32}$/.test(m?.model)?m.model:null})
  }
  return rows
 })
 stage='COMPARE'
 const after=await snapshot()
 const native=await read(async tx=>balances(await ledger(tx,tid)))
 const matches=Object.entries(native).every(([k,v])=>Number(v)===after[k])
 const result={mutation,at:new Date().toISOString(),name:t.name,before,after,unchanged:JSON.stringify(before)===JSON.stringify(after),matches,metrics:Object.keys(native).length,reports}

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
