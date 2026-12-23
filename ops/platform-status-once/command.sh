#!/bin/bash
set -euo pipefail
id="$(docker ps -q --filter label=com.docker.compose.project=researchhub-backend --filter label=com.docker.compose.service=researchhub-api)"
[[ "$id" =~ ^[0-9a-f]{12,64}$ ]] || { echo STOP_CONTAINER; exit 1; }
[[ "$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$id")" = '05bd491cdd84555b8cf1232902c1f9954b275128' ]] || { echo STOP_VERSION; exit 1; }
[[ "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/researchhub-platform"}}{{.Type}}:{{.RW}}{{end}}{{end}}' "$id")" = volume:true ]] || { echo STOP_VOLUME; exit 1; }
docker exec -i "$id" node --input-type=module - <<'HUB_NODE' 2>/dev/null | grep -E '^(PT_OK [a-zA-Z0-9+/=]{100,4096}|STOP_[A-Z0-9_]+)$'
import {withIdentityStore} from './server/platform/auth-store.mjs'
import {createHash,randomBytes,publicEncrypt,createCipheriv} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
const approved={"recipient": "-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAnTduCWSuR9WJshu1ebT9\nNTP48fATt2GpZGPnotANHZN/Qmgq54M5a3ZeAEHTzj99iSlDTqwzJKAS9pLbC2HS\nPo3Ls/V2r5tWxdiAu5kNzaAhWWNiE3EXZPEgF80wVMoe6HE4G8NsyKnq5JVjG07o\nnT23cV4j4SIsFomITSHwp/3gtn7TcvwZmftquES/fcn5exvu4C7xbxs+lma3GSIe\nIEG8z2SNwy+yi8Pu9Lq/Z7AWd2sATBBEXqcndUzUHZ+DZjadU/Dh4b5TkK7X/XDV\n49M672yKiCkvF3bz6wvHk47U7bdU77r5cHjGUwLH4U80SPqSqEcu3ISYj0R9Dwks\nIybAyXamBqGtoFp0mPjRfbvOhvH2pqDhve3Fn4u+B3kyhPt5Gw6aKvn/+EdAvatX\nJuxQH3jYo3b5fElxuumB2hQvl1Q4PFrMW4yYn6ngIuSM+9115jqoRm9nbQw2qx0v\nYlchVZKG8F62s91+fUbyG8rJiA5jvuKwVvUyi7A1988VAgMBAAE=\n-----END PUBLIC KEY-----\n", "target": "78df2d664f6ca75a55ac51df064176767bafd09c4afc33c4bf9ef2dba1ec1cb1", "since": 1798029702000}
const run='__PT_RUN__'
const dir='/var/lib/researchhub-platform'
let stage='CHECK'
try{
 assert.equal(process.env.HUB_PLATFORM_AUTH_DIR,dir)
 assert(process.getuid()>0)
 const read=fn=>withIdentityStore(dir,fn,{write:false})
 const current=await read(d=>{
  const matched=d.prepare('SELECT account,version,active FROM identities').all()
   .filter(x=>createHash('sha256').update(x.account).digest('hex')===approved.target)
  assert.equal(matched.length,1)
  return matched[0]
 })
 const before=await read(d=>{
  const now=Date.now()
  const count=(query,...params)=>d.prepare('SELECT count(*) AS n FROM '+query).get(current.account,...params).n
  return {active:current.active===1,version:current.version,at:new Date(now).toISOString(),
   rotations:count("audit WHERE account=? AND event IN ('rotate','revoke')"),
   recentDenied:count("audit WHERE account=? AND event='login_denied' AND at>=?",approved.since),
   recentLogin:count("audit WHERE account=? AND event='login' AND at>=?",approved.since),
   window:count('attempts WHERE account=? AND started>?',now-300000),
   limited:d.prepare('SELECT count(*) AS n FROM attempts WHERE started>?').get(now-60000).n>=40}
 })
 const result={before,run}
 const key=randomBytes(32),iv=randomBytes(12)
 const cipher=createCipheriv('aes-256-gcm',key,iv)
 const enc=Buffer.concat([cipher.update(gzipSync(JSON.stringify(result))),cipher.final()])
 const keyBox=publicEncrypt({key:approved.recipient,oaepHash:'sha256'},key)
 console.log('PT_OK '+Buffer.concat([keyBox,iv,cipher.getAuthTag(),enc]).toString('base64'))
}catch(e){
 console.log('STOP_'+stage+'_'+(/^[A-Z0-9_]{1,45}$/.test(e.code||'')?e.code:'CHECK'))
 process.exitCode=1
}
HUB_NODE
