#!/bin/bash
set -euo pipefail
id="$(docker ps -q --filter label=com.docker.compose.project=researchhub-backend --filter label=com.docker.compose.service=researchhub-api)"
[[ "$id" =~ ^[0-9a-f]{12,64}$ ]] || { echo STOP_CONTAINER; exit 1; }
[[ "$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$id")" = 'f9e1c24df0c1c2d6eddfa24335f64e588fc77fbb' ]] || { echo STOP_VERSION; exit 1; }
[[ "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/researchhub-platform"}}{{.Type}}:{{.RW}}{{end}}{{end}}' "$id")" = volume:true ]] || { echo STOP_VOLUME; exit 1; }
docker exec -i "$id" node --input-type=module - <<'HUB_NODE' 2>/dev/null | grep -E '^(PT_OK [a-zA-Z0-9+/=]{100,4096}|STOP_[A-Z0-9_]+)$'
import assert from 'node:assert/strict'
import {withIdentityStore} from './server/platform/auth-store.mjs'
import {publicEncrypt,randomInt,createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
const approved={"target": "78df2d664f6ca75a55ac51df064176767bafd09c4afc33c4bf9ef2dba1ec1cb1", "recipient": "-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAllgmhldErfliyexR1ejw\n6R+MiWl+Sze9Tkg2IwDJ5ecjfQh/S8deKhCV0wV4vC7o0tTNsx5+OVpoAS7kCVN9\nYxtq/l+HJddX4jsIfjUK6AT+XWn/9/y5R7qlo5Odi2ot2m+kinWSdDntuOnJKmQD\nd8W4QAsU0tIfFG5un29WHUcUcvoDzt3nAftZvndLoPNCl++XKgEMjKbbVx0u0Rpf\n1ETKxcmWzJ1I+nbBuzCDzNOpB19S13cyj3Z5MFir+o6XnbtVw8X/yztfodakNx42\nUz5+Y32hmw831l9qC2pEJK4qibBwH++COuD6PMCXFvTq0bvDODKesaFPNss2HaSd\nO7xp/62+82fqH0cm6IhZ0NBvjok/SZXohWttGz6mhMXvvhjMbuTBwMkUgeG1/qK3\nJh5xQodwokXvP0uTWNWpXG4CQLH69i8J6ICa/Hq0pWqntfQUqtRqQqxlBtzQijDz\nsfFSkSTe5sZkske8a2Yxwz7UAadejfDmkFBBcERD0U9HAgMBAAE=\n-----END PUBLIC KEY-----\n"}
const run='__PT_RUN__'
const dir='/var/lib/researchhub-platform'
let step='CHECK'
try{
 assert(/^\d{8,16}$/.test(run)&&process.getuid()>0&&process.env.HUB_PLATFORM_AUTH_DIR===dir)
 const read=fn=>withIdentityStore(dir,fn,{write:false})
 const before=await read(db=>{
   const keys=db.prepare('SELECT account FROM identities WHERE active=1').all().filter(x=>createHash('sha256').update(x.account).digest('hex')===approved.target)
   assert.equal(keys.length,1)
   return db.prepare('SELECT account,grants,version FROM identities WHERE active=1 AND account=?').get(keys[0].account)
 })
 const {account,grants}=before
 assert.equal(before.version,1)
 const scope=JSON.parse(grants)
 assert(scope.length===1&&scope[0].id==='rh-kb-local-b0e2af9d-tenant'&&scope[0].permissions.includes('read'))
 const actor='jerryshichina via GitHub Actions '+run
 const reason='Named platform owner requested a password reset after local handoff mismatch'
 const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
 const password=Array.from({length:28},()=>alphabet[randomInt(alphabet.length)]).join('')
 const sealed=publicEncrypt({key:approved.recipient,oaepHash:'sha256'},Buffer.from(JSON.stringify({run,account,password}))).toString('base64')
 step='DELIVERY'
 const dest=dir+'/reset-'+run+'.sealed'
 fs.writeFileSync(dest,sealed,{flag:'wx',mode:0o600})
 assert.equal(fs.readFileSync(dest,'utf8'),sealed)
 step='ROTATE'
 const proc=spawnSync(process.execPath,['ops/platform-identity.mjs'],{
   input:JSON.stringify({action:'rotate',actor,account,password,reason}),timeout:15000,encoding:'utf8'
 })
 assert.equal(proc.status,0)
 const result=JSON.parse(proc.stdout)
 assert(result.version===2&&result.action==='rotate'&&result.active&&result.account===account)
 step='CHECK_AUDIT'
 await read(db=>{
   const after=db.prepare('SELECT grants,version,active FROM identities WHERE account=?').get(account)
   assert(after.active===1&&after.version===2&&grants===after.grants)
   assert.equal(db.prepare('SELECT count(*) n FROM sessions WHERE account=?').get(account).n,0)
   const events=db.prepare("SELECT detail FROM audit WHERE account=? AND event='rotate'").all(account)
   assert.equal(events.length,1)
   const event=JSON.parse(events[0].detail)
   assert(event.actor===actor&&event.reason===reason&&event.version===2)
 })
 console.log('PT_OK '+sealed)
}catch{
 console.log('STOP_'+step)
 process.exitCode=1
}

HUB_NODE
