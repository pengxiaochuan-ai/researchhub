import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createResearchDataImportAccess} from './research-data-import-access.mjs';
import {createResearchDataImports} from './research-data-imports.mjs';
import {createResearchDataImportNative} from '../../scripts/ai-research-data-import-native.mjs';

const actor={accountId:'admin',tenantId:'tenant',studyGroupId:'source',researchProjectId:'hub',role:'tenant_admin',isTenantAdmin:true,authVersion:7};
const study={studyId:'study',studyGroupId:'group',executionProjectId:'project',projectIntentId:'intent'};
const captureTarget={studyId:'study',subjectId:'subject',visitId:'visit'};
const input={requestKey:'key-1234',studyId:'study',preflightId:'preview',preflightVersion:1,captureTarget};
function setup(format){
 const buffer=Buffer.from('fixture'),sha256=createHash('sha256').update(buffer).digest('hex');
 const preview={previewHash:'a'.repeat(64),files:[{fileId:'file',format,fields:['subject_code','visit_code','value','completed'].map((name,i)=>({sheet:'Visit',column:i+1,name})),rows:[{sheet:'Visit',rowNumber:2,subjectCode:'SYN-01',visit:'BASELINE',issues:[],values:['SYN-01','BASELINE','2','true']}],rejectedRows:0}]};
 const preflight={id:'preview',source_refs:[{id:'file',version:1,sha256}],state:'previewed',version:1,preview_hash:preview.previewHash,result:preview};
 const form={id:'form',status:'published',schema:{fields:[{key:'value',type:'number',required:true},{key:'completed',type:'boolean',required:true}]},scoring:null};
 const owned={id:'subject',subjectId:'SYN-01',createdBy:'admin',acceptanceFixture:false,deletedAt:null};
 const enrollment={id:'enrollment',subjectId:'subject',protocolVersionId:'protocol',updatedAt:new Date(),status:'enrolled',acceptanceFixture:false};
 const visitPlan={id:'plan',protocolVersionId:'protocol',requirements:[{kind:'form_response',config:{formVersionId:'form'}}]};
 const visit={id:'visit',subjectId:'subject',enrollmentId:enrollment.id,protocolVersionId:'protocol',visitPlanId:visitPlan.id,version:1,status:'planned',updatedAt:new Date()};
 const events=[],scopeResource={...visit,subject:owned,enrollment,visitPlan};
 let row;
 const tx={
  $queryRaw:async()=>[],
  $queryRawUnsafe:async(sql,...params)=>{
   if(sql.includes('FROM rh_research.study_binding'))return [{id:'study'}];
   if(sql.includes('FROM rh_ai.research_data_preflights'))return [preflight];
   if(sql.includes('FROM rh_ai.research_data_uploads'))return [{state:'ready',version:1,source_sha256:sha256,byte_size:buffer.length,filename:'visit.'+format}];
   if(sql.startsWith('SELECT * FROM rh_ai.research_data_imports'))return row?[row]:[];
   if(sql.startsWith('INSERT INTO rh_ai.research_data_imports')){
    const [id,,,session_id,source_study_group_id,source_research_project_id,study_id,study_group_id,research_project_id,scope_key,source_preflight_id,source_preflight_version,request_key,confirmation_hash,snapshot,manifest]=params;
    row={id,session_id,source_study_group_id,source_research_project_id,study_id,study_group_id,research_project_id,scope_key,source_preflight_id,source_preflight_version,request_key,confirmation_hash,snapshot:JSON.parse(snapshot),target_manifest:JSON.parse(manifest),version:1,state:'planned'};
    return [row];
   }
   if(sql.startsWith('UPDATE rh_ai.research_data_imports')){row={...row,state:'committed',version:2,receipt:JSON.parse(params[0])};return [row];}
   if(sql.includes('SELECT rev.id'))return [{id:'revision'}];
   return [];
  },
  studyProtocolVersion:{findMany:async()=>[{id:'protocol',status:'executing',versionNumber:1,approvedPolicyVersionId:'policy'}]},
  studyExecutionPolicyVersion:{findFirst:async()=>({id:'policy',contentHash:'a'.repeat(64)})},
  formVersion:{findFirst:async()=>form},visitPlan:{findMany:async()=>[visitPlan]},
  subject:{findFirst:async()=>owned},studyEnrollment:{findMany:async()=>[enrollment],findFirst:async()=>enrollment},
  subjectVisit:{findFirst:async({where})=>where.id===visit.id?(where.subject?{id:visit.id}:scopeResource):null,findMany:async()=>[visit]},
  formAssignment:{findMany:async()=>[],findFirst:async()=>({subjectVisitId:'visit',mode:'researcher',formVersionId:'form'})},
  auditLog:{create:async({data})=>events.push(data.action)}
 };
 const auth=async()=>actor,authority=createResearchDataImportAccess({authorizeRead:auth});
 const core={authorizeFormalResponse:auth,lockCaptureScope:async()=>{},lockCaptureBinding:async(_tx,_s,b)=>assert.equal(b.requireCurrentConsent,true),
  assertVisitCaptureSchedule:async()=>{},assertCaptureMode:async()=>{},normalizeFormSchema:x=>x,normalizeAndValidateAnswers:(_,a)=>a,
  scorePublishedFormResponse:()=>({complete:true}),readFormalVisitInTransaction:async()=>scopeResource,
  assignVisitFormInTransaction:async(tx,u,s,visitId,formVersionId,check)=>{await check(tx,u,s,{kind:'assign',visitId,formVersionId});return{id:'assignment'};},
  writeAnswersInTransaction:async(tx,u,s,assignmentId,body,check)=>{await check(tx,u,s,{kind:'submit',assignmentId});events.push('submit');return{ref:{assignmentId,responseId:'response',revisionNo:1,contentHash:'a'.repeat(64)}};}
 };
 const native=createResearchDataImportNative({load:(_p,k)=>core[k],authority});
 const service=createResearchDataImports({studies:{withResearchStudyTransaction:(_u,_s,_k,fn)=>fn(tx,study)},sourceAccess:{inTransaction:(_tx,u,sid,fn)=>fn(tx,u),transaction:(_u,_sid,fn)=>fn(tx)},engine:{preview:()=>preview},storage:{getBuffer:async()=>buffer},scopeKey:'scope',resolveTargetIds:async()=>['study'],authorizeIngest:async()=>{},native,authority});
 return {events,tx,prepare:async body=>service.prepare(actor,'session',body),confirm:plan=>service.confirm(actor,'session',plan.id,{hash:plan.hash,version:plan.version})};
}
for(const format of ['csv','xlsx'])test('pinned '+format+' is scoped, rechecked at commit and recovered without another submission',async()=>{
 const {events,prepare,confirm,tx}=setup(format);
 await assert.rejects(prepare({...input,captureTarget:undefined}),{code:'DATA_IMPORT_OBJECT_FORBIDDEN'});
 await assert.rejects(prepare({...input,captureTarget:{...captureTarget,studyId:'another'}}),{code:'DATA_IMPORT_INPUT_INVALID'});
 await assert.rejects(prepare({...input,captureTarget:{...captureTarget,visitId:'another'}}),{code:'DATA_IMPORT_OBJECT_FORBIDDEN'});
 const plan=await prepare(input);assert.equal(plan.captureTarget.subjectCode,'SYN-01');
 await assert.rejects(prepare({...input,captureTarget:{...captureTarget,subjectId:'other'}}),{code:'DATA_IMPORT_REQUEST_CONFLICT'});
 const find=tx.subjectVisit.findFirst;tx.subjectVisit.findFirst=async()=>null;
 await assert.rejects(confirm(plan),{code:'DATA_IMPORT_OBJECT_FORBIDDEN'});tx.subjectVisit.findFirst=find;
 const saved=await confirm(plan);assert.equal(saved.receipt.visits[0].id,'visit');assert.equal((await confirm(plan)).state,'committed');
 assert.deepEqual(events,['researchhub.data.import.planned','submit','researchhub.data.import.committed']);
});
