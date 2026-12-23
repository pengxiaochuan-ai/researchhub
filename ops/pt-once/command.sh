#!/bin/bash
set -euo pipefail
id="$(docker ps -q --filter label=com.docker.compose.project=researchhub-backend --filter label=com.docker.compose.service=researchhub-api)"
[[ "$id" =~ ^[0-9a-f]{12,64}$ ]] || { echo STOP_CONTAINER; exit 1; }
[[ "$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$id")" = 'd6b8c2c5f31e0a55ea299b5e660fb461b5d119fa' ]] || { echo STOP_VERSION; exit 1; }
[[ "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/researchhub-platform"}}{{.Type}}:{{.RW}}{{end}}{{end}}' "$id")" = volume:true ]] || { echo STOP_VOLUME; exit 1; }
docker exec -i "$id" node --input-type=module - <<'HUB_NODE' 2>/dev/null | grep -E '^(PT_OK [a-zA-Z0-9+/=]{100,4096}|STOP_[A-Z0-9_]+)$'
import {createCipheriv} from 'node:crypto'
const approved={"account": "qiyan.jerryshi", "name": "qiyan.jerryshi", "related": ["17666da2683f1df1a091209331c1b77076880933117c03174e1cc589656cadcb"], "permissions": ["read", "adjust", "resolve"], "recipient": "-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEArMea9nSij+/bVOaxyjgM\nbmZp1iz/BGXBLPlZhZhg/NIRMG4N+89yxts+YVjmQZ41QvVh94iA8j1t+XmkPv0j\nv4Cyu/gECHVjW8LMtGc6LMyIHiNSr7L5kqxJItOYcC0ylBUWj66Y6EZLYNIStNMF\nwzX/4xdpxLM20TY2XSZE+ZIpYKQ+0idJGCZ6SZ5ZK7G7eKrxi8j3+tY7wEtIurbp\nPwNhT789au4eQTq25gXIVYBSljn126e3Rvlrw46qIVxqhHTFwMZfOKSPVb/LUqF0\n8KWYrapk459XoAp7FLgYrxUQrfoCjsIdgpyKI7kdIjKwjvcBpXz9RWIisolEdikx\nIZAsc4MUewI3v21RGDnjmPRoy8qJMlxu7TTyL8rGaRPRXomizckQZ15VCDZAbceI\nXqsZunm5Bo09woed92abzIvgMu/tcPf9E+GzTtUmSNKUnaGDjS0vadHZxkxmg81t\nY9z4PmbZgzE77uqHjxTgyCpEJvMm0lEH6nQ2yzotHNQTAgMBAAE=\n-----END PUBLIC KEY-----\n"}
const run='__PT_RUN__'
import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs'
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs'
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs'
import {operatorIdFor} from './server/platform/operator.mjs'
import {withIdentityStore} from './server/platform/auth-store.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {publicEncrypt,randomBytes,createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'

const tid='rh-kb-local-b0e2af9d-tenant'
const hash=x=>createHash('sha256').update(x).digest('hex')
const dir='/var/lib/researchhub-platform',file=dir+'/platform-auth.sqlite'
const count=()=>fs.existsSync(file)?withIdentityStore(dir,d=>d.prepare('select count(*) n from identities').get().n,{write:false}):0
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
 const initial=await count()
 const result={utc:new Date().toISOString(),initial,uid:ds.uid,mode:ds.mode&511,node:process.versions.node,ledger:before}
stage='FIRST'
 assert.equal(initial,0)
 assert(approved.related.length===1 && approved.permissions.join()==='read,adjust,resolve')
 const {account,name,related,permissions,recipient}=approved
 const reason='用户明确授权首位平台管理员 · GitHub production '+run
 const actor='github:jerryshichina'
 const operatorId=operatorIdFor(tid,account)
 const excludeAccountIds=[operatorId]
 stage='LINK'
 await read(async tx=>{
   const where={tenantId:tid}
   const existing=await tx.account.count({where:{...where,id:{startsWith:'rh-platop-'},NOT:{id:operatorId}}})
   assert.equal(existing,0)
   for(const ref of related){
     const rows=await tx.$queryRaw`SELECT id,role::text AS role FROM public.account
 WHERE "tenantId"=${tid} AND "emailVerifiedAt" IS NOT NULL
 AND encode(sha256(convert_to(lower("emailNormalized"),'UTF8')),'hex')=${ref}`
     assert.equal(rows.length,1)
     assert(rows[0].role!=='platform_admin')
     if(!excludeAccountIds.includes(rows[0].id))excludeAccountIds.push(rows[0].id)
   }
 })
 const cli=(task,request)=>{
  const p=spawnSync(process.execPath,['ops/platform-'+task+'.mjs'],{input:JSON.stringify(request),encoding:'utf8',timeout:16000})
  assert.equal(p.status,0)
  return JSON.parse(p.stdout.trim().split('\n').pop())
 }
 const operation=action=>cli('operator',{tenantId:tid,account,actor,reason,action})
 stage='STATUS'
 const prev=operation('status')
 assert(prev.operatorId===operatorId&&['missing','active'].includes(prev.status))
 stage='OPERATOR'
 const op=operation('grant')
 assert(op.operatorId===operatorId&&op.status==='active')
 stage='VERIFY_OPERATOR'
 assert.equal(operation('status').status,'active')
 const password=randomBytes(27).toString('base64url')
 const secret=Array.from(randomBytes(32),v=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[v&31]).join('')
 const sealed=publicEncrypt({key:recipient,oaepHash:'sha256'},Buffer.from(JSON.stringify({password,secret}))).toString('base64')
 stage='IDENTITY'
 const envelope=dir+'/first-'+hash(recipient)+'.sealed'
 fs.writeFileSync(envelope,sealed,{flag:'wx',mode:0o600})
 const identity=cli('identity',{action:'grant',actor,reason,account,name,password,secret,tenants:[{id:tid,operatorId,permissions,excludeAccountIds}]})
 assert(identity.active&&identity.version===1)
 stage='AUDIT'
 const proof=await withIdentityStore(dir,db=>db.prepare("SELECT count(*) n FROM audit WHERE event='grant' AND account=?").get(account).n,{write:false})
 assert.equal(proof,1)
 assert.equal(await count(),1)
 const verified=await withIdentityStore(dir,db=>db.prepare('SELECT active,grants FROM identities WHERE account=?').get(account),{write:false})
 assert.equal(verified.active,1)
 assert.deepEqual(JSON.parse(verified.grants),[{id:tid,operatorId,permissions,excludeAccountIds}])
 assert.equal(fs.lstatSync(file).mode&511,384)
 const native=await read(tx=>tx.auditLog.count({where:{tenantId:tid,action:'platform.operator.grant',target:operatorId}}))
 assert.equal(native,1)
 stage='UNCHANGED'
 const after=await snapshot()
 Object.assign(result,{sealed,proof,native,linked:excludeAccountIds.length-1,version:identity.version,unchanged:JSON.stringify(before)===JSON.stringify(after),ledger:after})

 const key=randomBytes(32),iv=randomBytes(12)
 const cipher=createCipheriv('aes-256-gcm',key,iv)
 const enc=Buffer.concat([cipher.update(JSON.stringify(result)),cipher.final()])
 const keyBox=publicEncrypt({key:approved.recipient,oaepHash:'sha256'},key)
 console.log('PT_OK '+Buffer.concat([keyBox,iv,cipher.getAuthTag(),enc]).toString('base64'))
}catch(e){
 console.log('STOP_'+stage+'_'+(/^[A-Z0-9_]{1,45}$/.test(e.code||'')?e.code:'CHECK'))
 process.exitCode=1
}finally{if(prisma)await Promise.all([prisma.app.$disconnect(),prisma.elevated.$disconnect()])}

HUB_NODE
