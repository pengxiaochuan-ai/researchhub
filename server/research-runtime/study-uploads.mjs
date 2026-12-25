import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {access,constants,mkdir,lstat} from 'node:fs/promises';
import {createMaterialAccess} from '../ai-agent/session-materials-controller.mjs';
import {bindResearchDataControllers} from '../ai-agent/research-data-controller.mjs';
import {bindSessionMediaControllers} from '../ai-agent/session-media-controller.mjs';
import {bindSessionMediaIngestsControllers} from '../ai-agent/session-media-ingests-controller.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {createDataAgentTargets} from '../ai-agent/data-agent-targets.mjs';
import {createSessionMedia} from '../ai-agent/session-media.mjs';
import {createMediaChunkSnapshot} from '../ai-agent/session-media-snapshot.mjs';
import {createSessionMediaIngests} from '../ai-agent/session-media-ingests.mjs';
import {createResearchDataStaging} from '../ai-agent/research-data-staging.mjs';
import {createResearchDataImportAccess} from '../ai-agent/research-data-import-access.mjs';
import {createResearchDataImports,assertSourcePreflightCancellableInTx} from '../ai-agent/research-data-imports.mjs';
import {createSubjectProfileImports} from '../ai-agent/subject-profile-imports.mjs';
import {createNativeSubjectProfileAdapter} from '../../scripts/subject-profile-native.mjs';
import {createNativeResearchDataPreflight} from '../../scripts/ai-research-data-preflight.mjs';
import {createResearchDataImportNative} from '../../scripts/ai-research-data-import-native.mjs';
import {createMediaIngestNative} from '../../scripts/ai-session-media-ingest-native.mjs';
import {createMediaInspection} from '../../scripts/ai-session-media-inspection.mjs';
import {createEeglabInspection,inspectEeglabSignature,assertEeglabRuntimeReady} from '../../scripts/ai-session-eeglab-inspection.mjs';
import {assertDeploymentRequest} from '../http/deployment-request.mjs';
import {withDeploymentTransaction} from '../database/transactions.mjs';
import {coreLocation} from './dependencies.mjs';

const scopeKey='hub-study-uploads-v1';
const assembled=new WeakSet();
export const studyUploadsAvailable=config=>assembled.has(config);

// Native image/audio/video/download requests send no custom group headers.
// Resolve only the current account's own scope, then repeat the complete
// material/session authorization and object check in the ordinary app lane.
export async function contentPrincipal({transactionEnv,ids},user,sid){
 const denied=()=>{throw Object.assign(Error('MEDIA_NOT_FOUND'),{code:'MEDIA_NOT_FOUND',status:404});};
 if(user?.tenantId!==ids.tenant||!user.accountId||!Number.isSafeInteger(user.authVersion)||typeof sid!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(sid))denied();
 const source=await withDeploymentTransaction(transactionEnv,'direct',tx=>tx.session.findFirst({
  where:{id:sid,tenantId:ids.tenant,accountId:user.accountId,agentId:ids.tenant+'-kb-research',channel:'knowledge',status:'active',deletedAt:null},
  select:{studyGroupId:true,researchProjectId:true},
 }),{readOnly:true});
 if(!source?.studyGroupId||!source.researchProjectId)denied();
 return {...user,...source};
}

export async function createRuntimeStudyUploads({foundation,config,load,require,prisma,env}){
 const {transactionEnv,ids,storage,runtimePolicy}=foundation;
 const python=env.RH_EEGLAB_PYTHON;
 const directory=env.HUB_MEDIA_CHUNK_DIR??join(tmpdir(),'researchhub-media-chunks');
 if(!isAbsolute(directory)||!python||!isAbsolute(python))throw Error('STUDY_MEDIA_CONFIGURATION_REQUIRED');
 await mkdir(directory,{mode:0o700,recursive:true});
 if(!(await lstat(directory)).isDirectory())throw Error('STUDY_MEDIA_DIRECTORY_REQUIRED');
 await access(directory,constants.R_OK|constants.W_OK|constants.X_OK);
 const [eeglabRuntime]=await Promise.all([assertEeglabRuntimeReady(python),
  promisify(execFile)('unzip',['-v'],{timeout:5000,maxBuffer:65536}),
  ...['ffmpeg','ffprobe'].map(bin=>promisify(execFile)(bin,['-version'],{timeout:5000,maxBuffer:65536}))]);
 const allowed=req=>{try{return assertDeploymentRequest(req,runtimePolicy,{json:false});}catch{return false;}};
 const sourceAccess=createMaterialAccess({env:transactionEnv,ids,load});
 const studies=createResearchStudiesService({
  prisma,scope:config.scope,lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),
  createResearchProject:()=>{throw Error('UPLOAD_PROJECT_CREATION_FORBIDDEN');},
 });
 const targets=createDataAgentTargets({studies,sourceAccess,authorizeIngest:load('ingest/ingest-authorization','authorizeIngestInTransaction')});
 const resolveTargetIds=async(user,sid)=>(await targets.list(user,sid)).items.map(item=>item.id);
 const parseRange=load('sessions/sessions.service','parseAttachmentByteRange');
 const Chunk=load('sessions/chat-chunk-upload','ChatChunkUploadStore');
 const chunks=new Chunk({rootDirectory:directory,allowedExtensions:new Set(['.mp4','.mov','.webm','.png','.jpg','.jpeg','.wav','.mp3','.m4a','.eeglab'])});
 const media=createSessionMedia({
  access:sourceAccess,chunks,storage,parseRange,readChunks:createMediaChunkSnapshot({directory}),
  inspectSignature:input=>/\.eeglab$/.test(input.filename)?inspectEeglabSignature(input):load('sessions/chat-upload-inspector','inspectChatUploadFile')(input),
  inspectMedia:createMediaInspection({parse:load('ingest/media-inspection','parseFfprobeOutput'),classify:load('ingest/media-inspection','classifyFfprobeFailure'),inspectEeglab:createEeglabInspection({python})}),
 });
 const archive=bindSessionMediaControllers({load,require,service:media,chunks,eeglabRuntime,mediaSourceAllowed:allowed,
  contentPrincipal:(user,sid)=>contentPrincipal(foundation,user,sid)});
 const ingests=createSessionMediaIngests({
  studies,sourceAccess,storage,parseRange,scopeKey,resolveTargetIds,
  resolveSourceScope:(user,_sid,row)=>row?{studyGroupId:row.source_study_group_id,researchProjectId:row.source_research_project_id}:{studyGroupId:user.studyGroupId,researchProjectId:user.researchProjectId},
  native:createMediaIngestNative({load,scopeKey,allowNativeTargets:true}),
 });
 const registration=bindSessionMediaIngestsControllers({require,service:ingests,mediaSourceAllowed:allowed,
  bindSessionScope:Controller=>{
   for(const [key,arg] of [['RequireStudyGroup'],['RequireResearchProject'],['RequireStudyGroupMenu','workbench'],['RequireStudyGroupPermission','chat.use']]){
    const decorate=load('common/decorators',key);
    (arg?decorate(arg):decorate())(Controller);
   }
  }});

 const engine=createNativeResearchDataPreflight({load,require});
 const authority=createResearchDataImportAccess({authorizeRead:load('study-operations/formal-response-authority','authorizeFormalResponse')});
 const imports=createResearchDataImports({studies,sourceAccess,authority,engine,storage,scopeKey,resolveTargetIds,
  authorizeIngest:load('ingest/ingest-authorization','authorizeIngestInTransaction'),native:createResearchDataImportNative({load,authority})});
 const executionLogs=new (load('common/execution-log.service','ExecutionLogService'))({directory:join(tmpdir(),'researchhub-profile-import-logs'),timezone:'Asia/Shanghai'});
 const profiles=createSubjectProfileImports({access:sourceAccess,targets,storage,
  native:createNativeSubjectProfileAdapter({load,coreRoot:coreLocation(config.core),executionLogs}),
  lockCaptureScope:load('study-operations/protocol-migration-lock','lockCaptureScope')});
 const staging=createResearchDataStaging({access:sourceAccess,engine,storage,assertCancellation:async(...args)=>{
  await assertSourcePreflightCancellableInTx(...args);
  await profiles.assertSourceCancellationInTx(...args);
 }});
 const data=bindResearchDataControllers({load,require,service:staging,imports:{service:imports},profiles,researchDataSourceAllowed:allowed});
 assembled.add(config);
 return{Controllers:[...archive.Controllers,...registration.Controllers,data.Controller],
  readTechnicalSource:ingests.readTechnicalSource,readFeatureSource:ingests.readFeatureSource,mediaScopeKey:scopeKey,
  limitedMediaRead:ingests.limitedReadInTx,limitedImportRead:createLimitedImportReader({authority,sourceAccess})};
}

// Import-only users retain exactly the objects covered by a current read grant.
// Never infer access from a past receipt without rechecking its session and grant.
export function createLimitedImportReader({authority,sourceAccess}){
 return async(tx,u,c)=>{
  const grants=await tx.$queryRawUnsafe(`SELECT source_session_id,source_study_group_id,source_research_project_id FROM rh_ai.research_data_import_access
   WHERE tenant_id=$1 AND study_id=$2 AND study_group_id=$3 AND research_project_id=$4 AND account_id=$5 AND scope_key=$6
    AND status='active' AND expires_at>statement_timestamp() AND 'result.read'=ANY(capabilities)`,
   u.tenantId,c.studyId,c.studyGroupId,c.executionProjectId,u.accountId,scopeKey);
  const subjects=new Set(),visits=new Set();
  for(const row of grants){
   const source={sessionId:row.source_session_id,studyGroupId:row.source_study_group_id,researchProjectId:row.source_research_project_id};
   try{
    let actor;
    try{actor=await sourceAccess.inTransaction(tx,{...u,studyGroupId:source.studyGroupId,researchProjectId:source.researchProjectId},source.sessionId,async(_tx,current)=>current);}
    finally{await tx.$queryRawUnsafe("SELECT set_config('app.study_group_id',$1,true),set_config('app.research_project_id',$2,true),set_config('app.account_id',$3,true)",c.studyGroupId,c.executionProjectId,u.accountId);}
    const current=await authority.currentInTx(tx,actor,c,source,{scopeKey,capability:'result.read'});
    current.allowedSubjectIds.forEach(id=>subjects.add(id));current.allowedVisitIds.forEach(id=>visits.add(id));
   }catch(e){if(![403,404].includes(e.status??e.getStatus?.()))throw e;}
  }
  return subjects.size?{subjectIds:[...subjects],visitIds:[...visits]}:null;
 };
}
