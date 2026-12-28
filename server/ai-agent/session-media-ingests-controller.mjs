import {captureErrors} from '../../src/feature-capture-messages.js';
import {pipeline} from 'node:stream/promises';
import {mediaIngestTargetQuery} from './session-media-ingests.mjs';
export function bindSessionMediaIngestsControllers({require,service,mediaSourceAllowed,bindSessionScope}){
 const {Controller,Get,Post,Req,Res,Param,Body,Query,HttpException}=require('@nestjs/common');
 const messages={...captureErrors,MEDIA_QUALITY_BUSY:'正在计算其他原件，请稍后重试。',MEDIA_QUALITY_UNAVAILABLE:'原件已保留，暂未完成采集质量测量，请稍后核对。',MEDIA_INGEST_INPUT:'关联信息无效，请核对所选研究和被试。',MEDIA_INGEST_NOT_FOUND:'登记记录不存在，或当前无权查看。',MEDIA_INGEST_PERMISSION:'当前没有此原件或被试的登记／读取权限。',MEDIA_INGEST_PERMISSION_CHANGED:'登记权限已变化，请重新核对关联信息。',MEDIA_INGEST_SOURCE_UNAVAILABLE:'原件尚未通过文件检查，请先核对上传状态。',MEDIA_INGEST_TARGET_NOT_READY:'当前访视暂不能登记原件，请核对访视状态。',MEDIA_INGEST_TARGET_CHANGED:'研究或被试状态已变化，请重新核对。',MEDIA_INGEST_SOURCE_CHANGED:'原件或关联依据已变化，本次未继续登记。',MEDIA_INGEST_VERSION:'登记状态已变化，请先核对原操作结果。',MEDIA_INGEST_REQUEST_CONFLICT:'此操作已对应另一份关联信息，请先核对原操作。',MEDIA_INGEST_ALREADY_REGISTERED:'原件已有登记记录，请查看原操作结果。'};
 const invoke=async(req,fn)=>{req.res?.setHeader('Cache-Control','no-store');if(!mediaSourceAllowed(req))throw new HttpException({code:'MEDIA_ORIGIN_REJECTED',message:'请求来源未通过核验，请刷新当前页面后核对原操作。'},403);try{return await fn();}catch(e){if(e.getStatus){if(e.getStatus()===416){const r=e.getResponse()?.contentRange;if(/^bytes \*\/[0-9]+$/.test(r??''))req.res?.setHeader('Content-Range',r);}throw e;}throw new HttpException({code:messages[e.code]?e.code:'MEDIA_INGEST_UNAVAILABLE',message:messages[e.code]??'暂时无法核对原件登记结果，请保留原操作并核对，不要重复登记。'},e.status??503);}};
 class SessionMediaIngestController{
  targets(req,sid,mid,query={}){return invoke(req,()=>service.targets(req.user,sid,mid,mediaIngestTargetQuery(query,req.originalUrl??req.url)));}
  prepare(req,sid,mid,body){return invoke(req,()=>service.prepare(req.user,sid,mid,body));}
  get(req,sid,mid,operation){return invoke(req,()=>service.get(req.user,sid,mid,operation));}
  confirm(req,sid,mid,operation,body){return invoke(req,()=>service.confirm(req.user,sid,mid,operation,body));}
  receipt(req,sid,mid,key){return invoke(req,()=>service.receipt(req.user,sid,mid,key));}
 }
 Controller('sessions/:id/media/:mediaId')(SessionMediaIngestController);
 bindSessionScope?.(SessionMediaIngestController);
 const p=SessionMediaIngestController.prototype;
 for(const[name,verb,path]of[['targets',Get,'ingest-targets'],['prepare',Post,'ingests'],['get',Get,'ingests/:operationId'],['confirm',Post,'ingests/:operationId/confirm'],['receipt',Get,'ingest-receipts/:requestKey']]){
  const d=Object.getOwnPropertyDescriptor(p,name);verb(path)(p,name,d);Req()(p,name,0);Param('id')(p,name,1);Param('mediaId')(p,name,2);
  if(name==='prepare')Body()(p,name,3);else if(name==='get'||name==='confirm')Param('operationId')(p,name,3);else if(name==='receipt')Param('requestKey')(p,name,3);
  if(name==='targets')Query()(p,name,3);
  if(name==='confirm')Body()(p,name,4);
 }
 class SubjectMediaIngestController{
  list(req,studyId,subjectId,query){return invoke(req,()=>service.subjectList(req.user,studyId,subjectId,query));}
  get(req,studyId,subjectId,ingestId){return invoke(req,()=>service.subjectGet(req.user,studyId,subjectId,ingestId));}
  quality(req,studyId,subjectId,ingestId,body){return invoke(req,()=>service.quality(req.user,studyId,subjectId,ingestId,body));}
  async content(req,studyId,subjectId,ingestId,res){const value=await invoke(req,()=>service.content(req.user,studyId,subjectId,ingestId,req.headers.range));res.status(value.status);res.set(value.headers);try{await pipeline(value.stream,res);}catch{if(!res.destroyed)res.destroy();}}
 }
 Controller('research-studies/:studyId/subjects/:subjectId/session-media-ingests')(SubjectMediaIngestController);
 const q=SubjectMediaIngestController.prototype;
 Post(':ingestId/quality')(q,'quality',Object.getOwnPropertyDescriptor(q,'quality'));
 Req()(q,'quality',0);Param('studyId')(q,'quality',1);Param('subjectId')(q,'quality',2);Param('ingestId')(q,'quality',3);Body()(q,'quality',4);
 for(const[name,path]of[['list',''],['get',':ingestId'],['content',':ingestId/content']]){const d=Object.getOwnPropertyDescriptor(q,name);Get(path)(q,name,d);Req()(q,name,0);Param('studyId')(q,name,1);Param('subjectId')(q,name,2);if(name==='list')Query()(q,name,3);else Param('ingestId')(q,name,3);if(name==='content')Res()(q,name,4);}
 return{Controllers:[SessionMediaIngestController,SubjectMediaIngestController],service,limitedReadInTx:service.limitedReadInTx};
}
