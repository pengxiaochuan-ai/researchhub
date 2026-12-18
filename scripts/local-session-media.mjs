import {bindSessionMediaControllers} from '../server/ai-agent/session-media-controller.mjs';
import {createSessionMedia} from '../server/ai-agent/session-media.mjs';
import {createLocalMaterialAccess} from './local-session-materials.mjs';
import {createMediaInspection} from './ai-session-media-inspection.mjs';
import {inspectMediaSchema,mediaSqlHash} from './ai-session-media-schema.mjs';
import {withFixtureTransaction} from '../../app/server/scripts/wp01/fixture-guard.mjs';
import {createMediaChunkSnapshot} from '../server/ai-agent/session-media-snapshot.mjs';
import {mediaSourceAllowed,mediaSourceMetadata} from '../server/ai-agent/session-media-origin.mjs';
import {assertEeglabSchemaReady} from './ai-session-eeglab-schema.mjs';
import {createEeglabInspection,inspectEeglabSignature,assertEeglabRuntimeReady,defaultEeglabPython} from './ai-session-eeglab-inspection.mjs';

export async function createLocalSessionMedia({env,ids,load,require,storage,directory}){
 const state=await withFixtureTransaction(env,'direct',tx=>inspectMediaSchema(tx),{readOnly:true});
 if(state.receipt?.sqlHash!==mediaSqlHash||state.receipt.catalogHash!==state.catalogHash)throw Error('MEDIA_SCHEMA_NOT_READY');
 await withFixtureTransaction(env,'direct',assertEeglabSchemaReady,{readOnly:true});
 const eeglabPython=env.RH_EEGLAB_PYTHON??defaultEeglabPython,eeglabRuntime=await assertEeglabRuntimeReady(eeglabPython);
 const Chunk=load('sessions/chat-chunk-upload','ChatChunkUploadStore');
 const chunks=new Chunk({rootDirectory:directory,allowedExtensions:new Set(['.mp4','.mov','.webm','.png','.jpg','.jpeg','.wav','.mp3','.m4a','.eeglab'])});
 const service=createSessionMedia({access:createLocalMaterialAccess({env,ids,load}),chunks,storage,readChunks:createMediaChunkSnapshot({directory}),
  inspectSignature:input=>/\.eeglab$/.test(input.filename)?inspectEeglabSignature(input):load('sessions/chat-upload-inspector','inspectChatUploadFile')(input),
  inspectMedia:createMediaInspection({parse:load('ingest/media-inspection','parseFfprobeOutput'),classify:load('ingest/media-inspection','classifyFfprobeFailure'),inspectEeglab:createEeglabInspection({python:eeglabPython})}),
  parseRange:load('sessions/sessions.service','parseAttachmentByteRange')});
 return bindSessionMediaControllers({load,require,service,chunks,eeglabRuntime,mediaSourceAllowed,
  contentPrincipal:user=>({...user,studyGroupId:ids.group,researchProjectId:ids.project}),
  onOriginRejected:req=>console.warn(JSON.stringify({event:'local_media_source_rejected',...mediaSourceMetadata(req)}))});
}
