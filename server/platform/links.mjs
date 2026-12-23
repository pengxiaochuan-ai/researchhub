import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {readFileSync,lstatSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {forbidden,fail,requireScope,digest} from './policy.mjs';
import {validateGrants,validAccount} from './auth-store.mjs';

const unavailable = () => fail(503,'PLATFORM_TENANT_OFFLINE','该租户的计量服务暂不可用。');
const sign = (key,packet) => createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify(packet)).digest();
const endpoint = '/api/platform/tenant-meter';
export function readLinks(file=process.env.HUB_PLATFORM_LINKS_FILE) {
  if(!file || !isAbsolute(file)) unavailable();
  const stat=lstatSync(file);
  if(!stat.isFile() || stat.uid!==process.getuid() || stat.mode&0o077 || stat.size>262144) unavailable();
  return JSON.parse(readFileSync(file,'utf8'));
}

export function createLinks({localTenant,localRun,load=readLinks,send=fetch}) {
  const used=new Map();
  async function forward(actor,command) {
    const grant=requireScope(actor,command.tenantId);
    const peer=load().outgoing?.find(e=>e.tenantId===command.tenantId);
    if(!peer || !/^[a-f0-9]{64}$/.test(peer.key)) unavailable();
    const origin=new URL(peer.origin);
    if(origin.protocol!=='https:' || origin.origin!==peer.origin) unavailable();
    const packet={tenantId:command.tenantId,actorId:actor.id,grant,command,
      at:Date.now(),nonce:randomUUID()};
    const response=await send(origin.origin+endpoint,{method:'POST',redirect:'error',
      headers:{'content-type':'application/json',origin:origin.origin},
      body:JSON.stringify({packet,mac:sign(peer.key,packet).toString('hex')}),signal:AbortSignal.timeout(9500)});
    const result=await response.json();
    if(!response.ok) {
      if([400,403,404,409,422].includes(response.status) && /^PLATFORM_[A-Z_]+$/.test(result.code))
        fail(response.status,result.code,String(result.message).slice(0,200));
      unavailable();
    }
    return result;
  }
  async function receive(body) {
    const {packet,mac}=body??{};
    function authorize() {
      const policy=load().incoming;
      if(!policy || !/^[a-f0-9]{64}$/.test(policy.key) || !/^[a-f0-9]{64}$/.test(mac) ||
         !packet || packet.tenantId!==localTenant || packet.command?.tenantId!==localTenant ||
         !validAccount(packet.actorId) || typeof packet.nonce!=='string' || packet.nonce.length!==36 ||
         !Number.isSafeInteger(packet.at) || Math.abs(Date.now()-packet.at)>15000 ||
         !timingSafeEqual(sign(policy.key,packet),Buffer.from(mac,'hex'))) forbidden();
      const mapping=policy.actors?.find(m=>m.actorId===packet.actorId);
      if(!mapping) forbidden();
      const [trusted]=validateGrants([{...mapping,id:localTenant}]);
      const [requested]=validateGrants([packet.grant]);
      if(requested.id!==localTenant || trusted.operatorId!==requested.operatorId) forbidden();
      trusted.permissions=trusted.permissions.filter(p=>requested.permissions.includes(p));
      trusted.excludeAccountIds=[...new Set([...trusted.excludeAccountIds,...requested.excludeAccountIds])];
      return {id:packet.actorId,tenants:[trusted]};
    }
    const actor=authorize();
    for(const [nonce,until] of used) if(Date.now()>until) used.delete(nonce);
    if(used.has(packet.nonce)) forbidden();
    used.set(packet.nonce,packet.at+15000);
    return localRun(actor,packet.command,async()=>{
      const fresh=authorize();
      if(digest(actor)!==digest(fresh)) forbidden();
      return fresh;
    });
  }
  return {forward,receive};
}
