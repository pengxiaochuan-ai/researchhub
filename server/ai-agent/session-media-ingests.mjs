import {checkPairedIngest} from '../research-execution/feature-capture.mjs';
import {measureRaw,qualityVersion,qualityValues} from './session-raw-quality.mjs';
import{randomUUID}from'node:crypto';
import{materialDigest}from'./session-material-contract.mjs';
import{assertMediaObject,mediaIsImage}from'./session-media.mjs';
import{mediaIsAudio}from'./session-audio-contract.mjs';
import{mediaIsEeglab}from'./session-eeglab-contract.mjs';
import{mediaIngestFail as fail,mediaIngestId as id,mediaIngestOnly as only,normalizeMediaIngest,mediaIngestSnapshot,mediaInspectionRef}from'./session-media-ingest-contract.mjs';

export function mediaIngestTargetQuery(query={},rawUrl){
 only(query,['studyId']);if(query.studyId!==undefined&&!id(query.studyId))fail('MEDIA_INGEST_INPUT',400);
 if(rawUrl!==undefined){const params=new URL(rawUrl,'http://media-query.invalid').searchParams;if([...params.keys()].some(k=>k!=='studyId'||params.getAll(k).length!==1)||params.size!==Object.keys(query).length||params.get('studyId')!==(query.studyId??null))fail('MEDIA_INGEST_INPUT',400);}
 return query;
}
export function createSessionMediaIngests({studies,sourceAccess,native,storage,scopeKey,sourceScope,allowedStudyIds,parseRange,resolveTargetIds,resolveSourceScope}){
 const allowed=new Set(allowedStudyIds);
 const sourceUser=(u,sid,row)=>({...u,...(resolveSourceScope?resolveSourceScope(u,sid,row):sourceScope)});
 const knownTarget=studyId=>allowed.has(studyId)||typeof resolveTargetIds==='function';
 const sourceFailure=e=>Object.assign(Error(e.message??'MEDIA_INGEST_SOURCE_UNAVAILABLE'),{cause:e,status:e.status??e.getStatus?.()??503,code:e.code??e.getResponse?.()?.code??'MEDIA_INGEST_SOURCE_UNAVAILABLE',mediaSourceFailure:true});
 const restore=(tx,u,c)=>tx.$queryRawUnsafe(`SELECT set_config('app.study_group_id',$1,true),set_config('app.research_project_id',$2,true),set_config('app.account_id',$3,true)`,c.studyGroupId,c.executionProjectId,u.accountId);
 async function sourceInTx(tx,u,c,sid,mid,row){
  try{return await sourceAccess.inTransaction(tx,sourceUser(u,sid,row),sid,async(connection,actor)=>{
   if(['tenantId','accountId','authVersion'].some(k=>actor[k]!==u[k])||![actor.studyGroupId,actor.researchProjectId].every(id))fail('MEDIA_INGEST_PERMISSION',403);
   const source={studyGroupId:actor.studyGroupId,researchProjectId:actor.researchProjectId,sessionId:sid};
   const [media]=await connection.$queryRawUnsafe(`SELECT * FROM rh_ai.session_media_uploads WHERE tenant_id=$1 AND account_id=$2 AND session_id=$3 AND study_group_id=$4 AND research_project_id=$5 AND id=$6 FOR SHARE`,actor.tenantId,actor.accountId,sid,source.studyGroupId,source.researchProjectId,mid);
   if(!media)fail('MEDIA_INGEST_NOT_FOUND',404);return{actor,media,source};
  });}catch(e){throw sourceFailure(e);}finally{await restore(tx,u,c);}
 }
 function run(u,sid,mid,studyId,fn,row){
  if(![sid,mid,studyId].every(id))fail('MEDIA_INGEST_INPUT',400);
  if(!knownTarget(studyId))fail('MEDIA_INGEST_PERMISSION',403);
  return studies.withResearchStudyTransaction(u,studyId,'read',async(tx,c)=>{
   const state=await sourceInTx(tx,u,c,sid,mid,row);return fn(tx,state.actor,c,state.source,state.media);
  });
 }
 async function meta(u,sid,mid,{planId,key}={}){
  if(![sid,mid].every(id)||planId&&!id(planId)||key&&!id(key))fail('MEDIA_INGEST_INPUT',400);
  return sourceAccess.transaction(sourceUser(u,sid),sid,async(tx,a)=>{
   const [row]=await tx.$queryRawUnsafe(`SELECT * FROM rh_ai.session_media_ingests WHERE tenant_id=$1 AND account_id=$2 AND session_id=$3 AND media_id=$4 AND scope_key=$5${planId?' AND id=$6':key?' AND request_key=$6':" AND state='committed'"} ORDER BY created_at DESC,id DESC LIMIT 1`,a.tenantId,a.accountId,sid,mid,scopeKey,...(planId?[planId]:key?[key]:[]));return row??null;
  });
 }
 async function locked(tx,u,row){
  const [current]=await tx.$queryRawUnsafe(`SELECT * FROM rh_ai.session_media_ingests WHERE tenant_id=$1 AND account_id=$2 AND id=$3 AND scope_key=$4 FOR UPDATE`,u.tenantId,u.accountId,row.id,scopeKey);
  if(!current)fail('MEDIA_INGEST_NOT_FOUND',404);return current;
 }
 async function authority(tx,u,c,source,media,row,capability,expected=false){
  return native.currentInTx(tx,u,c,source,{capability,mediaId:media.id,subjectId:row?.subject_id,visitId:row?.visit_id,expectedRef:expected?row.permission_ref:undefined});
 }
 async function audit(tx,u,c,sid,action,target){return tx.auditLog.create({data:{tenantId:u.tenantId,studyGroupId:c.studyGroupId,accountId:u.accountId,action:'hub_media_ingest_'+action,target,meta:{sessionId:sid,studyId:c.studyId}}});}
 async function view(tx,u,c,source,media,row,checkQuality){
  const permission=await authority(tx,u,c,source,media,row,'result.read');
  if(row.study_id!==c.studyId||row.study_group_id!==c.studyGroupId||row.research_project_id!==c.executionProjectId||row.session_id!==source.sessionId||row.source_study_group_id!==source.studyGroupId||row.source_research_project_id!==source.researchProjectId)fail('MEDIA_INGEST_SOURCE_CHANGED');
  if(row.media_id!==media.id||row.source_sha256!==media.source_sha256||media.archive_state!=='archived')fail('MEDIA_INGEST_SOURCE_CHANGED');
  const target=await native.targetInTx(tx,u,c,row.subject_id,row.visit_id,row.collected_at?.toISOString()??null,{permission});
  let quality,technicalAnalysis;
  if(row.state==='committed'){
   if(checkQuality&&native.qualityAllowed&&await native.qualityAllowed(tx,u,c,permission,target)){
    if(target.enrollment?.id!==row.enrollment_id||target.protocol?.id!==row.protocol_id||media.version!==row.source_version||
       materialDigest(mediaInspectionRef(media))!==materialDigest(row.snapshot.source.inspection))fail('MEDIA_INGEST_SOURCE_CHANGED');
    quality={state:'pending'};
    if(checkQuality.write)await tx.$queryRawUnsafe('SELECT id FROM public.modality_file WHERE id=$1 AND "tenantId"=$2 FOR UPDATE',row.modality_file_id,u.tenantId);
   }
   const file=await tx.modalityFile.findFirst({where:{id:row.modality_file_id,tenantId:u.tenantId,subjectId:row.subject_id,subjectVisitId:row.visit_id,createdBy:u.accountId,deletedAt:null,kind:'raw',modality:mediaIsEeglab(media)?'eeg':mediaIsAudio(media)?'audio':mediaIsImage(media)?'tongue':'video'},select:{id:true,storageKey:true,meta:true}});
   if(!file||file.storageKey!==media.storage_key||file.meta?.sha256!==row.source_sha256||file.meta?.hubMediaIngest?.id!==row.id)fail('MEDIA_INGEST_NOT_FOUND',404);
   if(quality){
    const kind=row.snapshot.source.modality??'video',saved=file.meta.hubTechnicalQuality;
    if(file.meta.storageVerifiedSha256!==media.source_sha256)fail('MEDIA_INGEST_SOURCE_CHANGED');
    if(saved){
     const values=qualityValues(kind,saved.values,media.inspection);
     if(saved.sourceSha256!==row.source_sha256||saved.registration!==row.id||saved.version!==qualityVersion||!values||!Number.isFinite(Date.parse(saved.at)))fail('MEDIA_INGEST_SOURCE_CHANGED');
     quality={state:'measured',version:qualityVersion,at:saved.at,values};
    }else if(checkQuality.failed){
     await tx.processingStatus.create({data:{tenantId:u.tenantId,subjectId:row.subject_id,modality:kind,
      step:qualityVersion,status:'undetermined',alert:true,detail:'采集质量未能计算，请复核原件与处理状态。登记 '+row.id}});
     await audit(tx,u,c,row.session_id,'quality_failed',row.id);
    }else if(checkQuality.write){
     const values=qualityValues(kind,checkQuality.values,media.inspection);
     if(!values)fail('MEDIA_QUALITY_UNAVAILABLE',503);
     quality={state:'measured',version:qualityVersion,at:new Date().toISOString(),values};
     const alert=Boolean(values.nonFinite||values.constantChannels||values.uniform||values.fullScale||values.peak===0||
      kind==='video'&&(values.samples===1||values.duplicates===values.samples-1));
     await tx.processingStatus.create({data:{tenantId:u.tenantId,subjectId:row.subject_id,modality:kind,
      step:qualityVersion,status:values.nonFinite?'undetermined':'complete',alert,
      detail:(alert?'采集质量有待复核项。':'技术测量已完成，待复核。')+'登记 '+row.id}});
     const entry=await audit(tx,u,c,row.session_id,'quality_recorded',row.id);
     await tx.modalityFile.update({where:{id:file.id},data:{meta:{...file.meta,hubTechnicalQuality:{
      ...quality,sourceSha256:row.source_sha256,registration:row.id,auditId:entry.id}}}});
    }
    if(!saved&&!checkQuality.start&&!checkQuality.write){
     // Reopening a durable registration must not erase a failed measurement.
     // A successful remeasurement above always supersedes a prior failure.
     const failure=await tx.auditLog.findFirst({where:{tenantId:u.tenantId,studyGroupId:c.studyGroupId,
      researchProjectId:c.executionProjectId,accountId:u.accountId,action:'hub_media_ingest_quality_failed',target:row.id},
      select:{meta:true}});
     if(failure?.meta?.sessionId===row.session_id&&failure.meta.studyId===c.studyId)quality.state='unavailable';
    }
    if(checkQuality.start&&quality.state==='pending')await audit(tx,u,c,row.session_id,'quality_started',row.id);
    if(quality.state==='measured'&&!checkQuality.analysis){
     if(!checkQuality.write)await audit(tx,u,c,row.session_id,'quality_viewed',row.id);
     if(u.role==='tenant_admin'&&u.isTenantAdmin===true&&await completedVisit(tx,u,c,row,'BASELINE',{newPlan:true}))
      technicalAnalysis={protocolVersionId:row.protocol_id};
    }
   }
  }
  return{...(technicalAnalysis?{technicalAnalysis}:{}),...(quality?{quality}:{}),id:row.id,version:row.version,state:row.state,confirmationHash:row.confirmation_hash,requestKey:row.request_key,
   source:{mediaId:row.media_id,sha256:row.source_sha256,byteSize:Number(media.byte_size),...(mediaIsEeglab(media)?{modality:'eeg'}:mediaIsAudio(media)?{modality:'audio'}:mediaIsImage(media)?{modality:'tongue'}:{}),inspection:row.snapshot.source.inspection},
   study:{id:c.studyId,name:target.studyName},subject:{id:target.subject.id,subjectCode:target.subject.subjectId},visit:target.visit?{id:target.visit.id,name:target.visit.name}:null,
   collectedAt:row.collected_at?.toISOString()??null,...(row.receipt?{receipt:row.receipt,contentHref:`/api/research-studies/${c.studyId}/subjects/${row.subject_id}/session-media-ingests/${row.id}/content`}:{})};
 }
 async function checkedMeta(u,sid,mid,query){const row=await meta(u,sid,mid,query);if(!row)fail('MEDIA_INGEST_NOT_FOUND',404);return row;}
 async function read(u,sid,mid,query){const row=await checkedMeta(u,sid,mid,query);return run(u,sid,mid,row.study_id,(tx,a,c,source,media)=>view(tx,a,c,source,media,row),row);}
 async function subjectRow(u,studyId,subjectId,ingestId,{expected,auditRead=false,checkQuality}={}){
  if(![studyId,subjectId,ingestId].every(id))fail('MEDIA_INGEST_INPUT',400);if(!knownTarget(studyId))fail('MEDIA_INGEST_NOT_FOUND',404);
  return studies.withResearchStudyTransaction(u,studyId,'read',async(tx,c)=>{
   await restore(tx,u,c);
   const [row]=await tx.$queryRawUnsafe(`SELECT * FROM rh_ai.session_media_ingests WHERE tenant_id=$1 AND account_id=$2 AND study_id=$3 AND subject_id=$4 AND id=$5 AND scope_key=$6 AND state='committed'`,u.tenantId,u.accountId,studyId,subjectId,ingestId,scopeKey);
   if(!row)fail('MEDIA_INGEST_NOT_FOUND',404);
   const {actor,media,source}=await sourceInTx(tx,u,c,row.session_id,row.media_id,row);
   if(checkQuality?.sha&&checkQuality.sha!==media.source_sha256)fail('MEDIA_INGEST_SOURCE_CHANGED');
   if(expected&&(row.version!==expected.row.version||media.version!==expected.media.version||media.source_sha256!==expected.media.source_sha256))fail('MEDIA_INGEST_SOURCE_CHANGED');
   const item=await view(tx,actor,c,source,media,row,checkQuality);
   if(auditRead)await audit(tx,actor,c,row.session_id,'read_opened',row.id);
   return{item,row,media};
  });
 }
 async function completedVisit(tx,u,c,row,code,{newPlan=false}={}){
  if(![row.visit_id,row.enrollment_id,row.protocol_id].every(id))return false;
  const scope={tenantId:u.tenantId,studyGroupId:c.studyGroupId,researchProjectId:c.executionProjectId,protocolVersionId:row.protocol_id};
  return Boolean(await tx.subjectVisit.findFirst({where:{
   ...scope,id:row.visit_id,subjectId:row.subject_id,enrollmentId:row.enrollment_id,acceptanceFixture:false,
   status:'completed',scheduleState:'scheduled',visitPlan:{is:{...scope,code,...(newPlan?{allowRepeat:false}:{})}},
  },select:{id:true}}));
 }
 // T15 already owns the authorization, subject and visit locks. Reuse its transaction,
 // never select by client-provided media IDs or run the decoder while taking a snapshot.
 function readTechnicalSource(tx,u,context,binding){
  return readOriginal(tx,u,context,binding,'BASELINE');
 }
 function readFeatureSource(tx,u,context,binding){
  if(!id(binding?.visitCode)||!['tongue','audio','eeg'].includes(binding.modality))fail('MEDIA_INGEST_INPUT',400);
  return readOriginal(tx,u,context,binding,binding.visitCode,true);
 }
 async function readOriginal(tx,u,context,{subjectId,visitId,enrollmentId,protocolVersionId,modality},code,feature=false){
  if(!context||context.tenantId!==undefined&&context.tenantId!==u?.tenantId)fail('MEDIA_INGEST_PERMISSION',403);
  const c={...context,tenantId:u?.tenantId,projectIntentId:context.projectIntentId??null};
  if(![u?.tenantId,u?.accountId,c.studyId,c.studyGroupId,c.executionProjectId,subjectId,visitId,enrollmentId,protocolVersionId].every(id)||
     !knownTarget(c.studyId)||!['tongue','eeg','audio','video'].includes(modality))fail('MEDIA_INGEST_INPUT',400);
  await restore(tx,u,c);
  // Keep all active candidates until cardinality has been checked. A second raw file
  // must not disappear merely because its measurement is not yet available.
  const rows=await tx.$queryRawUnsafe(`SELECT i.*, f.meta #>> '{hubTechnicalQuality,auditId}' AS quality_audit_id,
    f.meta #>> '{hubTechnicalQuality,state}' AS quality_state, f.status AS file_status
   FROM rh_ai.session_media_ingests i JOIN public.modality_file f ON f.id=i.modality_file_id
    AND f."tenantId"=i.tenant_id AND f."createdBy"=i.account_id AND f."subjectId"=i.subject_id
    AND f."subjectVisitId"=i.visit_id AND f."deletedAt" IS NULL AND f.kind='raw' AND f.modality=$9
   WHERE i.tenant_id=$1 AND i.account_id=$2 AND i.study_id=$3 AND i.study_group_id=$4
    AND i.research_project_id=$5 AND i.subject_id=$6 AND i.visit_id=$7 AND i.scope_key=$8 AND i.state='committed'
   ORDER BY i.id LIMIT 2 FOR SHARE OF i,f`,
   u.tenantId,u.accountId,c.studyId,c.studyGroupId,c.executionProjectId,subjectId,visitId,scopeKey,modality);
  if(rows.length!==1)fail(feature?'MEDIA_INGEST_SOURCE_CHANGED':'MEDIA_INGEST_SOURCE_UNAVAILABLE');
  const row=rows[0],auditId=row.quality_audit_id;
  if(row.enrollment_id!==enrollmentId||row.protocol_id!==protocolVersionId||row.quality_state!=='measured'||!id(auditId)||
     row.file_status!=='needs_review'||row.receipt?.auditId!==row.audit_id||row.receipt?.modalityFileId!==row.modality_file_id)
   fail('MEDIA_INGEST_SOURCE_CHANGED');
  const {actor,media,source}=await sourceInTx(tx,u,c,row.session_id,row.media_id,row);
  const item=await view(tx,actor,c,source,media,row,{analysis:true});
  if(!item.quality)fail('MEDIA_INGEST_PERMISSION',403);
  if(item.quality.state!=='measured'||(item.source.modality??'video')!==modality||
     (row.snapshot.source.modality??'video')!==modality||!await completedVisit(tx,actor,c,row,code))
   fail('MEDIA_INGEST_SOURCE_CHANGED');
  const entry=await tx.auditLog.findFirst({where:{id:auditId,tenantId:u.tenantId,studyGroupId:c.studyGroupId,
   researchProjectId:c.executionProjectId,accountId:u.accountId,action:'hub_media_ingest_quality_recorded',target:row.id},
   select:{meta:true}});
  if(entry?.meta?.sessionId!==row.session_id||entry.meta.studyId!==c.studyId)fail('MEDIA_INGEST_SOURCE_CHANGED');
  // Do not propagate object keys or infrastructure error details to analysis clients.
  try{assertMediaObject(media,await storage.statObject(media.storage_key));}
  catch(error){
   if(!feature)fail('MEDIA_INGEST_SOURCE_UNAVAILABLE');
   if(['NoSuchKey','NotFound','MEDIA_SOURCE_CHANGED'].includes(error.code))fail('MEDIA_INGEST_SOURCE_CHANGED');
   fail('FEATURE_DECODE_UNAVAILABLE',503);
  }
  return{item,row,media,auditId};
 }
 const service={
  readTechnicalSource, readFeatureSource,
  async targets(u,sid,mid,query={}){
   mediaIngestTargetQuery(query);
   const current=await meta(u,sid,mid),items=[];
   if(current)return{items:[],current:await read(u,sid,mid,{planId:current.id})};
   const additional=!query.studyId&&resolveTargetIds?await resolveTargetIds(u,sid):[];if(!Array.isArray(additional)||additional.length>10000||!additional.every(id))fail('MEDIA_INGEST_TARGET_CHANGED');
   for(const studyId of query.studyId?[query.studyId]:new Set([...allowed,...additional])){try{items.push(await run(u,sid,mid,studyId,async(tx,a,c,source,media)=>{try{mediaInspectionRef(media);}catch(e){throw sourceFailure(e);}const permission=await authority(tx,a,c,source,media,null,'media.register');return native.candidatesInTx(tx,a,c,permission);}));}catch(e){if(query.studyId||e.mediaSourceFailure||![403,404,409].includes(e.status??e.getStatus?.()))throw e;}}
   return{items:items.filter(x=>x.subjects.length),current:null};
  },
  async prepare(u,sid,mid,body){
   const input=normalizeMediaIngest(body);
   const initial=await run(u,sid,mid,input.studyId,async(tx,a,c,source,media)=>{
    await native.currentInTx(tx,a,c,source,{capability:'media.register',mediaId:mid,subjectId:input.subjectId,visitId:input.subjectVisitId});mediaInspectionRef(media);return media;
   });
   assertMediaObject(initial,await storage.statObject(initial.storage_key));
   return run(u,sid,mid,input.studyId,async(tx,a,c,source,media)=>{
    const permission=await native.currentInTx(tx,a,c,source,{capability:'media.register',mediaId:mid,subjectId:input.subjectId,visitId:input.subjectVisitId});
    const target=await native.targetInTx(tx,a,c,input.subjectId,input.subjectVisitId,input.collectedAt,{write:true,permission}),snapshot=mediaIngestSnapshot(media,target,permission.permissionRef);
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',materialDigest([a.tenantId,a.accountId,sid,input.requestKey]));
    const [saved]=await tx.$queryRawUnsafe(`SELECT * FROM rh_ai.session_media_ingests WHERE tenant_id=$1 AND account_id=$2 AND session_id=$3 AND request_key=$4`,a.tenantId,a.accountId,sid,input.requestKey);
    if(saved){if(saved.media_id!==mid||saved.confirmation_hash!==snapshot.hash)fail('MEDIA_INGEST_REQUEST_CONFLICT');return view(tx,a,c,source,media,saved);}
    const [existing]=await tx.$queryRawUnsafe(`SELECT id FROM rh_ai.session_media_ingests WHERE tenant_id=$1 AND media_id=$2 AND state='committed'`,a.tenantId,mid);if(existing)fail('MEDIA_INGEST_ALREADY_REGISTERED');
    await checkPairedIngest(tx,a,c,snapshot,media.extension);
    const planId='rh-media-ingest-'+randomUUID(),entry=await audit(tx,a,c,sid,'planned',planId);
    const [row]=await tx.$queryRawUnsafe(`INSERT INTO rh_ai.session_media_ingests(id,tenant_id,account_id,session_id,source_study_group_id,source_research_project_id,media_id,source_version,source_sha256,study_id,study_group_id,research_project_id,scope_key,subject_id,enrollment_id,visit_id,protocol_id,collected_at,request_key,confirmation_hash,snapshot,permission_ref,audit_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,$22::jsonb,$23) RETURNING *`,planId,a.tenantId,a.accountId,sid,source.studyGroupId,source.researchProjectId,mid,media.version,media.source_sha256,c.studyId,c.studyGroupId,c.executionProjectId,scopeKey,input.subjectId,target.enrollment?.id??null,input.subjectVisitId,target.protocol?.id??null,input.collectedAt?new Date(input.collectedAt):null,input.requestKey,snapshot.hash,JSON.stringify(snapshot),JSON.stringify(permission.permissionRef),entry.id);
    return view(tx,a,c,source,media,row);
   });
  },
  get:(u,sid,mid,planId)=>read(u,sid,mid,{planId}),
  async receipt(u,sid,mid,key){const row=await meta(u,sid,mid,{key});return{found:Boolean(row),item:row?await read(u,sid,mid,{planId:row.id}):null};},
  async confirm(u,sid,mid,planId,body){
   only(body,['expectedVersion','confirmationHash']);if(!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion<1||!/^[a-f0-9]{64}$/.test(body.confirmationHash??''))fail('MEDIA_INGEST_INPUT',400);
   const old=await checkedMeta(u,sid,mid,{planId});
   const original=await run(u,sid,mid,old.study_id,async(tx,a,c,source,media)=>{await authority(tx,a,c,source,media,old,'result.read');return media;},old);
   assertMediaObject(original,await storage.statObject(original.storage_key));
   let created=false;
   const registeredItem=await run(u,sid,mid,old.study_id,async(tx,a,c,source,media)=>{
    // Serialize by original before target write locks; different confirmation plans
    // must resolve to one receipt, rather than an ambiguous uniqueness failure.
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',materialDigest([a.tenantId,mid,'media-ingest-register']));
    const row=await locked(tx,a,old);
    if(row.state==='committed'){if(body.confirmationHash!==row.confirmation_hash||body.expectedVersion!==row.version-1)fail('MEDIA_INGEST_VERSION');return view(tx,a,c,source,media,row);}
    const [registered]=await tx.$queryRawUnsafe(`SELECT id FROM rh_ai.session_media_ingests WHERE tenant_id=$1 AND media_id=$2 AND state='committed'`,a.tenantId,mid);
    if(registered)fail('MEDIA_INGEST_ALREADY_REGISTERED');
    if(row.state!=='planned'||row.version!==body.expectedVersion||row.confirmation_hash!==body.confirmationHash)fail('MEDIA_INGEST_VERSION');
    const permission=await authority(tx,a,c,source,media,row,'media.register',true),target=await native.targetInTx(tx,a,c,row.subject_id,row.visit_id,row.collected_at?.toISOString()??null,{write:true,permission});
    const snapshot=mediaIngestSnapshot(media,target,permission.permissionRef);if(snapshot.hash!==row.confirmation_hash)fail('MEDIA_INGEST_SOURCE_CHANGED');
    await checkPairedIngest(tx,a,c,snapshot,media.extension,true);
    const file=await tx.modalityFile.create({data:{tenantId:a.tenantId,subjectId:row.subject_id,subjectVisitId:row.visit_id,modality:mediaIsEeglab(media)?'eeg':mediaIsAudio(media)?'audio':mediaIsImage(media)?'tongue':'video',kind:'raw',storageKey:media.storage_key,filename:media.safe_filename,status:'needs_review',collectedAt:row.collected_at,createdBy:a.accountId,meta:{sha256:media.source_sha256,storageVerifiedSha256:media.source_sha256,size:Number(media.byte_size),mimetype:media.content_type,source:mediaIsEeglab(media)?'hub-session-eeglab':mediaIsAudio(media)?'hub-session-audio':mediaIsImage(media)?'hub-session-tongue-image':'hub-session-video',hubMediaIngest:{id:row.id,mediaId:mid,inspection:row.snapshot.source.inspection,orchestration:'triage_only',featuresGenerated:false,contentUnderstood:false}}}});
    const entry=await audit(tx,a,c,sid,'committed',row.id),receipt={schema:'hub-media-ingest-receipt.v1',confirmationHash:row.confirmation_hash,modalityFileId:file.id,registeredAt:file.createdAt.toISOString(),auditId:entry.id};
    const [committed]=await tx.$queryRawUnsafe(`UPDATE rh_ai.session_media_ingests SET state='committed',modality_file_id=$1,receipt=$2::jsonb,audit_id=$3,version=version+1 WHERE id=$4 AND version=$5 AND state='planned' RETURNING *`,file.id,JSON.stringify(receipt),entry.id,row.id,row.version);
    if(!committed)fail('MEDIA_INGEST_VERSION');created=true;return view(tx,a,c,source,media,committed);
   },old);
   if(!native.qualityAllowed||!registeredItem.visit)return registeredItem;
   // Registration is already durable. A decoder failure must never cause a second ingest.
   const {study,subject,id:registration}=registeredItem;
   if(!created)return service.subjectGet(u,study.id,subject.id,registration);
   try{
    return await service.quality(u,study.id,subject.id,registration,{sourceSha256:registeredItem.source.sha256});
   }catch{
    const current=await service.subjectGet(u,study.id,subject.id,registration);
    if(current.quality?.state==='pending')current.quality.state='unavailable';
    return current;
   }
  },
  async quality(u,studyId,subjectId,ingestId,body){
   only(body,['sourceSha256']);
   if(!/^[a-f0-9]{64}$/.test(body.sourceSha256??''))fail('MEDIA_INGEST_INPUT',400);
   const args=[u,studyId,subjectId,ingestId];
   const before=await subjectRow(...args,{checkQuality:{start:true,sha:body.sourceSha256}});
   if(!before.item.quality)fail('MEDIA_INGEST_PERMISSION',403);
   if(before.item.quality.state==='measured')return before.item;
   let values;
   try{
    assertMediaObject(before.media,await storage.statObject(before.media.storage_key));
    values=await measureRaw(storage,before.media,before.item.source.modality??'video');
   }catch(e){
    if(e.code!=='MEDIA_QUALITY_BUSY')await subjectRow(...args,{expected:before,checkQuality:{failed:true,write:true}});
    throw e;
   }
   const after=await subjectRow(...args,{expected:before,checkQuality:{write:true,values}});
   if(!after.item.quality)fail('MEDIA_INGEST_PERMISSION',403);
   return after.item;
  },
  async subjectList(u,studyId,subjectId,query={}){
   only(query,['limit','cursor','visitId','fileId']);const limit=String(query.limit??'20');if(![studyId,subjectId].every(id)||!/^([1-9]|1[0-9]|20)$/.test(limit)||query.cursor&&!id(query.cursor)||query.visitId&&!id(query.visitId)||query.fileId&&!id(query.fileId))fail('MEDIA_INGEST_INPUT',400);
   if(!knownTarget(studyId))return{items:[],nextCursor:null};
   return studies.withResearchStudyTransaction(u,studyId,'read',async(tx,c)=>{
    await restore(tx,u,c);
    const values=[u.tenantId,u.accountId,studyId,subjectId,scopeKey],predicates=["tenant_id=$1 AND account_id=$2 AND study_id=$3 AND subject_id=$4 AND scope_key=$5 AND state='committed'"];
    if(query.visitId){values.push(query.visitId);predicates.push(`visit_id=$${values.length}`);}if(query.fileId){values.push(query.fileId);predicates.push(`modality_file_id=$${values.length}`);}
    const where=predicates.join(' AND ');
    if(query.cursor){const [cursor]=await tx.$queryRawUnsafe(`SELECT id,created_at FROM rh_ai.session_media_ingests WHERE ${where} AND id=$${values.length+1}`,...values,query.cursor);if(!cursor)fail('MEDIA_INGEST_NOT_FOUND',404);values.push(cursor.created_at,cursor.id);predicates.push(`(created_at,id)<($${values.length-1},$${values.length})`);}
    values.push(Number(limit)+1);const rows=await tx.$queryRawUnsafe(`SELECT * FROM rh_ai.session_media_ingests WHERE ${predicates.join(' AND ')} ORDER BY created_at DESC,id DESC LIMIT $${values.length}`,...values),selected=rows.slice(0,Number(limit)),items=[];
    for(const row of selected){const {actor,source,media}=await sourceInTx(tx,u,c,row.session_id,row.media_id,row);items.push(await view(tx,actor,c,source,media,row));}
    return{items,nextCursor:rows.length>Number(limit)?selected.at(-1).id:null};
   });
  },
  async subjectGet(u,studyId,subjectId,ingestId){return(await subjectRow(u,studyId,subjectId,ingestId,{checkQuality:{}})).item;},
  async content(u,studyId,subjectId,ingestId,range){
   const before=await subjectRow(u,studyId,subjectId,ingestId),{media,row}=before;
   assertMediaObject(media,await storage.statObject(media.storage_key));const bounds=parseRange(range,Number(media.byte_size));
   const verify=auditRead=>subjectRow(u,studyId,subjectId,ingestId,{expected:before,auditRead});
   await verify();const stream=await storage.getStream(media.storage_key,bounds?.start,bounds?.length);
   try{await verify(true);}catch(e){stream.destroy();throw e;}
   return{stream,status:bounds?206:200,headers:{'Content-Type':media.content_type,'Content-Disposition':mediaIsEeglab(media)?`attachment; filename="${media.id}.zip"`:`inline; filename="${media.safe_filename}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes','Content-Length':String(bounds?.length??media.byte_size),...(bounds?{'Content-Range':`bytes ${bounds.start}-${bounds.end}/${media.byte_size}`}:{})}};
  },
  async limitedReadInTx(tx,u,c){
   if(!knownTarget(c.studyId))return null;await restore(tx,u,c);
   const rows=await tx.$queryRawUnsafe(`SELECT * FROM rh_ai.session_media_ingests WHERE tenant_id=$1 AND account_id=$2 AND study_id=$3 AND scope_key=$4 AND state='committed'`,u.tenantId,u.accountId,c.studyId,scopeKey),subjectIds=[],visitIds=[];
   for(const row of rows){try{const {actor,source,media}=await sourceInTx(tx,u,c,row.session_id,row.media_id,row);await view(tx,actor,c,source,media,row);subjectIds.push(row.subject_id);if(row.visit_id)visitIds.push(row.visit_id);}catch(e){if(![403,404].includes(e.status??e.getStatus?.()))throw e;}}
   return subjectIds.length?{subjectIds:[...new Set(subjectIds)],visitIds:[...new Set(visitIds)]}:null;
  },
 };
 return service;
}
