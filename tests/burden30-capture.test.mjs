import assert from 'node:assert/strict';
import test from 'node:test';
import {policySectionsForEdit,policySectionsForSave,applyPolicySource} from '../src/execution-policy-session.js';
import {visitImportTargetsPath,researchDataImportRequestAllowed} from '../src/research-data-import-session.js';
import {createResearchDataImports} from '../server/ai-agent/research-data-imports.mjs';
import {createResearchDataImportNative} from '../scripts/ai-research-data-import-native.mjs';
test('reuse policy reference without filling decisions or overwriting other sources',()=>{
 const sections=policySectionsForEdit();
 sections.screening.source='方案第 1 版';
 sections.ethics.source='伦理批件';
 sections.site.status='configured';
 const next=applyPolicySource(sections,'screening');
 assert.equal(next.site.source,'方案第 1 版');
 assert.equal(next.ethics.source,'伦理批件');
 assert.equal(next.dataUse.source,'方案第 1 版');
 assert.equal(next.dataUse.status,'missing');
 assert.deepEqual(policySectionsForSave(next).dataUse,{status:'missing'});
 assert.equal(sections.site.source,'');
});
const capture={studyId:'study',subjectId:'subject',visitId:'visit'};
test('visit preflight is read-only, exact and rejects partial or duplicated scope',()=>{
 const path=visitImportTargetsPath('sid',capture);
 assert(researchDataImportRequestAllowed('GET',path));
 assert(!researchDataImportRequestAllowed('POST',path));
 assert(!researchDataImportRequestAllowed('GET',path+'&subjectId=other'));
 assert.throws(()=>visitImportTargetsPath('sid',{...capture,visitId:''}));
});
test('visit import checks the actual object, rejects existing data, and never falls back to another project',async()=>{
 const u={accountId:'admin',tenantId:'t'};
 const ctx={studyId:'study',studyGroupId:'g',executionProjectId:'p',projectIntentId:'intent'};
 const tx={
  $queryRawUnsafe:async sql=>sql.includes('SELECT title')?[{title:'合成课题'}]:[],
  subjectVisit:{findFirst:async()=>({id:'visit',subjectId:'subject',enrollmentId:'e',visitPlanId:'plan',status:'planned',scheduleState:'scheduled',subject:{createdBy:'admin'},enrollment:{id:'e',subjectId:'subject',protocolVersionId:'proto'},protocolVersionId:'proto',visitPlan:{protocolVersionId:'proto'}})},
  formAssignment:{findMany:async()=>[]}
 };
 const seen=[];
 const authority={currentInTx:async(_tx,_u,_t,_source,o)=>{
  assert.equal(o.capability,'visit.import');assert.deepEqual(o.captureTarget,capture);
  seen.push(o.visitId);
  return {actor:u,permissionRef:{id:'auth'}};
 }};
 const native=createResearchDataImportNative({load:()=>async()=>{},authority});
 native.targetInTx=async()=>({protocol:{id:'proto',versionNumber:1},form:{id:'form'},plans:[{id:'plan',requirements:[{kind:'form_response',config:{formVersionId:'form'}}]}]});
 const api=createResearchDataImports({scopeKey:'scope',allowedStudyIds:['other','study'],native,authority,
  studies:{withResearchStudyTransaction:async(_u,id,mode,run)=>{assert.equal(id,'study');assert.equal(mode,'read');return run(tx,ctx);}},
  sourceAccess:{inTransaction:async(_tx,actor,_sid,run)=>run(tx,actor)}});
 assert.deepEqual(await api.targets(u,'session',capture),{items:[{id:'study',name:'合成课题',protocolVersion:1}]});
 assert.deepEqual(seen,[undefined,'visit']);
 await assert.rejects(api.targets(u,'session',{studyId:'study'}),{status:400});
 assert.deepEqual(await api.targets(u,'session',{...capture,studyId:'unknown'}),{items:[]});
 tx.formAssignment.findMany=async()=>[{mode:'researcher',createdBy:'admin',status:'open',response:{status:'draft',answers:{a:0}}}];
 assert.deepEqual(await api.targets(u,'session',capture),{items:[]});
});
import {profileReceipt} from '../src/subject-profile-import-session.js';
import {designFailureMessage} from '../src/research-design-session.js';
import {memberReviewCondition} from '../server/governance-users/service.mjs';
test('profile recovery reads only the original receipt and verifies study, preflight and attempt',async()=>{
 const marker={studyId:'study',requestKey:'original',preflightId:'preview'};
 const item={id:'import',requestKey:'original',study:{id:'study'},preflight:{id:'preview',version:1},state:'planned',version:1,hash:'a'.repeat(64),sheetName:'Sheet1',fields:{field:{}},rows:[{subjectCode:'SYN',values:{field:0}}]};
 const read=result=>profileReceipt({client:{get:path=>{assert.equal(path,'/sessions/sid/profile-imports/receipts/original');return result;}},sessionId:'sid',marker,preflight:item.preflight});
 assert.equal(await read({found:true,item}),item);
 assert.equal(await read({found:false}),null);
 for(const diff of [{study:{id:'other'}},{requestKey:'other'},{preflight:{id:'preview',version:2}}])await assert.rejects(read({found:true,item:{...item,...diff}}));
});
test('research design distinguishes access, unavailable service and missing feature',()=>{
 assert.match(designFailureMessage({status:403}),/无权/);
 assert.match(designFailureMessage({status:503}),/服务暂不可用/);
 assert.match(designFailureMessage({status:403,code:'FEATURE_NOT_ENABLED'}),/尚未开放/);
 assert.equal(designFailureMessage({status:409,message:'新版本'}),'新版本');
});
test('review eligibility considers both active project and effective group capability',()=>{
 const user={account:{role:'researcher',isTenantAdmin:false},role:{menuPermissions:['workbench'],buttonPermissions:['study.review']}};
 const member={status:'active',roleKey:'project_manager'};
 assert.equal(memberReviewCondition(user,member,true),'eligible');
 assert.equal(memberReviewCondition(user,member,false),'unavailable');
 assert.equal(memberReviewCondition(user,{...member,status:'disabled'},true),'inactive');
 assert.equal(memberReviewCondition(user,{...member,roleKey:'researcher'},true),'project');
 user.role.buttonPermissions=[];
 assert.equal(memberReviewCondition(user,member,true),'group');
});
