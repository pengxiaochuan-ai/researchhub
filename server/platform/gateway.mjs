import {createPlatformAuth} from './auth.mjs';
import {createLinks} from './links.mjs';
import {tenantService} from './tenant.mjs';
import {badRequest, forbidden, notFound, validId, validKey, requireScope, exact} from './policy.mjs';
import {assertSessionOrigin} from '../auth/session.mjs';

const pageSize=15;
function filter(query) {
  exact(query,['kind','from','to','actor','q','status','page','tenantId','review']);
  if(Object.values(query).some(x=>typeof x!=='string'||x.length>160)) badRequest();
  if(query.tenantId && !validId(query.tenantId)) badRequest();
  if(query.page && !/^[1-9]\d{0,5}$/.test(query.page)) badRequest();
  return Number(query.page||1);
}

export async function gateway({actor,send,method,path,query={},body}) {
  const post=method==='POST';
  if(!post && method!=='GET') notFound();
  const page=filter(query);
  if(query.review&&(path!=='/reconciliations'||!['aged','advanced','missing'].includes(query.review)))badRequest();
  const scope=query.tenantId?[requireScope(actor,query.tenantId)]:actor.tenants;
  async function single(tenantId,op,id,params) {
    const g=requireScope(actor,tenantId);
    if(['adjustment','previewAdjustment'].includes(op) && !g.permissions.includes('adjust')) forbidden();
    if(op==='resolve' && !g.permissions.includes('resolve')) forbidden();
    return send({tenantId,op,id,body,query:params});
  }
  if(!post && path==='/tenants') {
    const items=await Promise.all(scope.map(async g=>{
      try {return await single(g.id,'summary');}
      catch(e) {
        if(e.status===401) throw e;
        return {id:g.id,permissions:[],unavailable:true,name:'租户 '+g.id};
      }
    }));
    return {items};
  }
  const match=path.match(/^\/tenants\/([\w-]{1,160})(?:\/(adjustments|reconciliations\/([\w-]{1,120}))\/(preview|confirm))?$/);
  if(match) {
    const [,tenantId,action,id,stage]=match;
    if(query.tenantId && query.tenantId!==tenantId) badRequest();
    if(!post && !action) return single(tenantId,'summary');
    if(!post || !action) notFound();
    const preview=stage==='preview';
    return single(tenantId,id?(preview?'previewResolution':'resolve'):(preview?'previewAdjustment':'adjustment'),id);
  }
  if(!post && path.startsWith('/operations/')) {
    const key=path.slice('/operations/'.length);
    if(!validKey(key)||!query.tenantId) badRequest();
    return single(query.tenantId,'receipt',key);
  }
  if(post || !['/records','/reconciliations'].includes(path)) notFound();
  const pending=path==='/reconciliations';
  const skip=(page-1)*pageSize;
  // Stable merge by event time. Each remote page is bounded; an unavailable
  // tenant is reported separately and never silently counted as zero.
  const unavailable=[];
  const pages=await Promise.all(scope.map(async ({id})=>{
    try {
      const offset=scope.length===1?skip:0;
      const end=skip+pageSize;
      let total=0;
      const items=[];
      for(let start=offset;start<end;start+=100) {
        const part=await single(id,pending?'pending':'records',undefined,
          {...query,limit:Math.min(100,end-start),offset:start});
        total=part.total;
        items.push(...part.items.map(item=>({...item,tenantId:id,tenantName:part.tenantName})));
        if(start+100>=total) break;
      }
      return {items,total};
    } catch(e) {
      if(scope.length===1 || e.status===401 || e.status===400) throw e;
      unavailable.push(id);
      return {items:[],total:0};
    }
  }));
  const start=scope.length===1?0:skip;
  const items=pages.flatMap(p=>p.items).sort((a,b)=>
    (pending?1:-1)*(a.time.localeCompare(b.time)||a.id.localeCompare(b.id)) || a.tenantId.localeCompare(b.tenantId));
  return {items:items.slice(start,start+pageSize),page,pageSize,total:pages.reduce((n,p)=>n+p.total,0),unavailable};
}

export function platformMiddleware({origin,tenantId,transaction,Billing,auth=createPlatformAuth({origin})}) {
  const localRun=tenantService({tenantId,transaction,Billing});
  const links=createLinks({localTenant:tenantId,localRun});
  return async function platform(req,res) {
    res.setHeader('Cache-Control','private, no-store');
    try {
      const {path,body,method}=req;
      if(method==='POST') {
        assertSessionOrigin(req,origin);
        if(!body || Buffer.byteLength(JSON.stringify(body))>16384) badRequest();
      }
      if(path==='/tenant-meter' && method==='POST') return res.json(await links.receive(body));
      if(!path.startsWith('/tokens/')) return await auth.handle(req,res,path,body);
      const actor=await auth.authenticate(req);
      const recheck=()=>auth.authenticate(req);
      const send=command=>command.tenantId===tenantId
        ? localRun(actor,command,recheck) : links.forward(actor,command);
      const result=await gateway({actor,send,method,path:path.slice(7),query:req.query,body});
      await recheck();
      return res.json(result);
    } catch(error) {
      if([400,401,403,404,409,422,429].includes(error.status)) {
        return res.status(error.status).json({code:error.code??'PLATFORM_REJECTED',message:error.message});
      }
      return res.status(503).json({code:'PLATFORM_UNAVAILABLE',message:'平台计量服务暂不可用，请稍后核对。'});
    }
  };
}
