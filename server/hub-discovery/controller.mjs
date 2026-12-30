import {assertSessionOrigin} from '../auth/session.mjs';
import {withFixtureTransaction} from '../database/transactions.mjs';
import {createDiscoveryService} from './service.mjs';
export function createHubDiscoveryController({env,ids,require,service,origin,readPrincipal}){
 const n=require('@nestjs/common'),{Controller,Get,Put,Param,Query,Req,Body,Res,SetMetadata,HttpException}=n;
 const api=service??createDiscoveryService({tenantId:ids.tenant,transact:operation=>withFixtureTransaction(env,'app',operation)});
 const principal=async req=>{if(req.user)return req.user;if(!readPrincipal)return null;try{return await readPrincipal(req);}catch(e){if(e.status===401)return null;throw e;}};
 const write=(req,body,fn)=>{assertSessionOrigin(req,origin);if(req.headers?.['x-researchhub-request']!=='session-v1')throw Object.assign(new Error('请从当前站点提交。'),{status:403,code:'DISCOVERY_ORIGIN_REJECTED'});if(Object.keys(req.query??{}).length)throw Object.assign(new Error('保存参数无效。'),{status:400,code:'DISCOVERY_QUERY_INVALID'});if(Buffer.byteLength(JSON.stringify(body??null))>128*1024)throw Object.assign(new Error('内容过大。'),{status:413,code:'DISCOVERY_INPUT_TOO_LARGE'});return fn();};
 const respond=async(response,fn)=>{response.setHeader('Cache-Control','no-store');try{return await fn();}catch(e){if(e.status)throw new HttpException({code:e.code,message:e.message},e.status);throw new HttpException({code:'DISCOVERY_UNAVAILABLE',message:'内容暂时无法读取，请稍后重试。'},503);}};
 class DiscoveryController{}
 Controller('hubs/:hubKey')(DiscoveryController);
 const route=(verb,path,name,params,operation,isPublic=false)=>{DiscoveryController.prototype[name]=async function(...args){const res=args[params.length];return respond(res,()=>operation(...args.slice(0,params.length)));};verb(path)(DiscoveryController.prototype,name,Object.getOwnPropertyDescriptor(DiscoveryController.prototype,name));params.forEach((decorator,i)=>decorator(DiscoveryController.prototype,name,i));Res({passthrough:true})(DiscoveryController.prototype,name,params.length);if(isPublic)SetMetadata('isPublic',true)(DiscoveryController.prototype,name,Object.getOwnPropertyDescriptor(DiscoveryController.prototype,name));};
 route(Get,'discovery-admin/study-options','studyOptions',[Param('hubKey'),Query(),Req()],(h,q,r)=>api.studyOptions(h,q,r.user));
 for(const kind of ['opportunities','related-studies']){
  const name=kind==='opportunities'?'opportunities':'relatedStudies';
  route(Get,kind,name,[Param('hubKey'),Query(),Req()],async(h,q,r)=>api.list(h,kind,q,await principal(r)),true);
  route(Get,kind+'/:id',name+'Detail',[Param('hubKey'),Param('id'),Req()],async(h,id,r)=>api.detail(h,kind,id,await principal(r)),true);
  route(Get,'discovery-admin/'+kind,name+'Admin',[Param('hubKey'),Query(),Req()],(h,q,r)=>api.list(h,kind,q,r.user,{admin:true}));
  route(Get,'discovery-admin/'+kind+'/:id',name+'AdminDetail',[Param('hubKey'),Param('id'),Req()],(h,id,r)=>api.detail(h,kind,id,r.user,{admin:true}));
  route(Put,'discovery-admin/'+kind+'/:id',name+'Save',[Param('hubKey'),Param('id'),Req(),Body()],(h,id,r,b)=>write(r,b,()=>api.mutate(h,kind,id,r.user,b)));
 }
 route(Put,'opportunities/:id/follow','followOpportunity',[Param('hubKey'),Param('id'),Req(),Body()],(h,id,r,b)=>write(r,b,()=>api.follow(h,id,r.user,b)));
 return DiscoveryController;
}
