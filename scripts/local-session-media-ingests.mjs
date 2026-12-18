import {bindSessionMediaIngestsControllers} from '../server/ai-agent/session-media-ingests-controller.mjs';
import{readFileSync}from'node:fs';
import{materialDigest}from'../server/ai-agent/session-material-contract.mjs';
import{createSessionMediaIngests}from'../server/ai-agent/session-media-ingests.mjs';
import{createMediaIngestNative}from'./ai-session-media-ingest-native.mjs';
import{createLocalMaterialAccess}from'./local-session-materials.mjs';import{createLocalResearchPrisma}from'./research-creation-local-integration.mjs';import{createResearchStudiesService}from'../server/research-studies/commands.mjs';
import{inspectMediaIngestSchema,mediaIngestSqlHash}from'./ai-session-media-ingest-schema.mjs';import{withFixtureTransaction}from'../../app/server/scripts/wp01/fixture-guard.mjs';import{mediaSourceAllowed}from'../server/ai-agent/session-media-origin.mjs';
import{validateMediaIngestScope}from'./ai-session-media-ingest-scope.mjs';
import{createDataAgentTargets}from'../server/ai-agent/data-agent-targets.mjs';
import{assertNativeMediaTargetGuardReady}from'./ai-session-media-native-target-guard.mjs';
const cfgFile=new URL('../.tmp/ai-video-binding-2026-11-16/authorized-scope.json',import.meta.url);
export async function createLocalSessionMediaIngests({env,ids,load,require,storage,transaction}){
 const constraints={checkpoint:JSON.parse(readFileSync(new URL('../.tmp/ai-media-origin-2026-11-16/live/checkpoint.json',import.meta.url))),registered:JSON.parse(readFileSync(new URL('../.tmp/ai-file-data-2026-11-12/p05-authorized-scope.json',import.meta.url))).registeredObjects};
 const initial=validateMediaIngestScope(JSON.parse(readFileSync(cfgFile)),ids,constraints),fingerprint=materialDigest(initial);
 const config=()=>{const c=validateMediaIngestScope(JSON.parse(readFileSync(cfgFile)),ids,constraints);if(materialDigest(c)!==fingerprint)throw Error('MEDIA_INGEST_CONFIG_CHANGED');return c;};
 const ready=await withFixtureTransaction(env,'direct',tx=>inspectMediaIngestSchema(tx),{readOnly:true});if(ready.tables!==2||ready.receipt?.sqlHash!==mediaIngestSqlHash||ready.receipt.catalogHash!==ready.catalogHash)throw Error('MEDIA_INGEST_SCHEMA_NOT_READY');
 await (transaction?transaction(assertNativeMediaTargetGuardReady):withFixtureTransaction(env,'direct',assertNativeMediaTargetGuardReady,{readOnly:true}));
 const prisma=createLocalResearchPrisma({tenantId:ids.tenant,transaction:transaction??(fn=>withFixtureTransaction(env,'app',fn))}),studies=createResearchStudiesService({prisma,scope:{product:'researchhub',allowedTenantIds:[ids.tenant]},lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),createResearchProject:()=>{throw Error('MEDIA_INGEST_CREATION_FORBIDDEN');}});
 const boundary=(u,c,source,mid)=>{const cfg=config(),a=Object.values(cfg.actors).find(a=>a.accountId===u.accountId);if(!a||c.studyId!==cfg.target.studyId||source.sessionId!==a.sessionId)return{mediaIds:[],subjectIds:[],visitIds:[]};return{mediaIds:[a.mediaId],subjectIds:[a.subjectId],visitIds:a.visit?[a.visit.id]:[]};};
 const sourceAccess=createLocalMaterialAccess({env,ids,load,...(transaction?{transaction:(_u,fn)=>transaction(fn)}:{})});
 const sourceScope=(u,_sid,row)=>row?{studyGroupId:row.source_study_group_id,researchProjectId:row.source_research_project_id}:{studyGroupId:u.studyGroupId??initial.source.studyGroupId,researchProjectId:u.researchProjectId??initial.source.researchProjectId};
 const targets=createDataAgentTargets({studies,sourceAccess,authorizeIngest:load('ingest/ingest-authorization','authorizeIngestInTransaction')});
 const service=createSessionMediaIngests({studies,sourceAccess,native:createMediaIngestNative({load,scopeKey:initial.scopeKey,boundary,allowNativeTargets:true}),storage,scopeKey:initial.scopeKey,sourceScope:initial.source,allowedStudyIds:[initial.target.studyId],resolveSourceScope:sourceScope,resolveTargetIds:async(u,sid)=>(await targets.list({...u,...sourceScope(u,sid)},sid)).items.map(x=>x.id),parseRange:load('sessions/sessions.service','parseAttachmentByteRange')});
 return bindSessionMediaIngestsControllers({require,service,mediaSourceAllowed});
}
