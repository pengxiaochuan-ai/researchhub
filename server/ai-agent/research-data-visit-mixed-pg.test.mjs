// Temporary synthetic tenant. All application requests share an outer transaction that must roll back.
import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {approveNewAnalysisFixtureAccount} from '../research-analysis/analysis-admission-fixture.mjs';
import {createT15AnalysisFixture} from '../research-analysis/t15-analysis-fixture.mjs';
import {normalizePolicySections} from '../research-execution/policy-input.mjs';
import {requestHash} from '../research-studies/contract.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createSessionMaterials} from './session-materials.mjs';
import {createMaterialAccess,materialNativeOperations} from './session-materials-controller.mjs';
import {bindResearchDataControllers} from './research-data-controller.mjs';
import {createResearchDataStaging} from './research-data-staging.mjs';
import {createResearchDataImports,assertSourcePreflightCancellableInTx} from './research-data-imports.mjs';
import {createResearchDataImportAccess} from './research-data-import-access.mjs';
import {createNativeResearchDataPreflight} from '../../scripts/ai-research-data-preflight.mjs';
import {createResearchDataImportNative} from '../../scripts/ai-research-data-import-native.mjs';

const root=process.env.RH_TEST_WORKSPACE_ROOT||fileURLToPath(new URL('../../../',import.meta.url));
const {loadFixtureInput}=await import(resolve(root,'app/server/scripts/wp01/local-config.mjs'));
const {assertFixtureTarget,validateFixtureConfig,withFixtureTransaction}=await import(resolve(root,'app/server/scripts/wp01/fixture-guard.mjs'));
const {env}=loadFixtureInput(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
const {load,require}=runtimeDependencies();
const scopeKey='hub-study-uploads-v1';
const key=()=> 'p1-'+randomUUID();
const context=(tx,s,u)=>tx.$queryRawUnsafe(
 "SELECT set_config('app.tenant_id',$1,true),set_config('app.study_group_id',$2,true),set_config('app.research_project_id',$3,true),set_config('app.account_id',$4,true),set_config('app.auth_version',$5,true)",
 s.tenantId,s.studyGroupId,s.researchProjectId,u.accountId,String(u.authVersion));

async function fixture(tx,prefix){
 const base=await createT15AnalysisFixture(tx,prefix,0);
 const {id,scope,user:admin}=base;
 await approveNewAnalysisFixtureAccount(tx,base);
 const account=await tx.account.create({data:{tenantId:id.tenant,username:'importer',displayName:'合成研究者',passwordHash:'synthetic-only',role:'researcher'}});
 await approveNewAnalysisFixtureAccount(tx,base,account.id);
 const owner={...scope,accountId:account.id,role:account.role,isTenantAdmin:false,authVersion:account.authVersion};
 const role=await tx.permissionRole.create({data:{tenantId:id.tenant,key:'synthetic-researcher',name:'合成研究者',
  menuPermissions:['knowledge','workbench','data'],buttonPermissions:['knowledge.edit','chat.use','data.upload']}});
 await tx.studyGroupMembership.create({data:{tenantId:id.tenant,studyGroupId:id.group,accountId:owner.accountId,roleId:role.id}});
 const project=await tx.researchProject.create({data:{tenantId:id.tenant,studyGroupId:id.group,code:'IMPORT',name:'合成导入目标'}});
 const s={...scope,researchProjectId:project.id};
 for(const membership of [scope,s])await tx.researchProjectMembership.create({data:{...membership,accountId:owner.accountId,roleKey:'researcher'}});
 const agent={tenantId:id.tenant,agentId:id.tenant+'-kb-research'};
 await tx.agent.create({data:{tenantId:id.tenant,id:agent.agentId,key:'synthetic-import',type:'research',name:'合成上传',opencodeRoot:'test-only'}});
 await tx.agentConfig.create({data:{...agent,identity:'synthetic only',model:{},tools:['file.read'],env:{},skillsEnabled:[]}});
 await tx.agentAccess.create({data:{...agent,scopeKey:'*'}});
 const sessions={},materials={};
 for(const u of [owner,admin]){
  const session=await tx.session.create({data:{...scope,...agent,accountId:u.accountId,channel:'knowledge',contextKey:'hub:lingshu-xinyu:conversation:'+randomUUID()}});
  sessions[u.accountId]=session.id;
  materials[u.accountId]=(await tx.session.create({data:{...scope,...agent,accountId:u.accountId,channel:'knowledge',contextKey:'hub:lingshu-xinyu:conversation:'+randomUUID()}})).id;
 }
 const intent=key(),studyId=key();
 await tx.$executeRawUnsafe("INSERT INTO rh_research.project_intent(id,tenant_id,owner_id,title) VALUES($1,$2,$3,'Synthetic import fixture')",intent,id.tenant,owner.accountId);
 await tx.$executeRawUnsafe('INSERT INTO rh_research.study_binding(id,tenant_id,project_intent_id,execution_project_id,study_group_id,is_default) VALUES($1,$2,$3,$4,$5,true)',studyId,id.tenant,intent,project.id,id.group);
 const template=await tx.formTemplate.create({data:{...s,key:'synthetic',name:'合成按访视录入'}});
 const fields=[
  {key:'weight',type:'number',label:'体重',required:true,unit:'kg',min:0,max:500},
  {key:'completed',type:'boolean',label:'已完成',required:true},
  {key:'extra',type:'number',label:'选填值',required:false},
  {key:'state',type:'select',label:'观察状态',required:false,options:[{label:'有',value:'present'},{label:'不适用',value:'not_applicable'}]}
 ];
 const schema={schemaVersion:'form-schema.v1',fields};
 const form=await tx.formVersion.create({data:{...s,templateId:template.id,versionNumber:1,status:'published',lockedAt:new Date(),schema}});
 const protocol=await tx.studyProtocolVersion.create({data:{...s,versionNumber:1,status:'draft',title:'合成采集',purpose:'仅事务内软件验证',primaryOutcomes:[]}});
 const na={status:'not_applicable',source:'事务内合成验收',reason:'无真实参与者'};
 const input=Object.fromEntries(['ethics','screening','researchConsent','dataUse','withdrawal','safety','blinding'].map(k=>[k,na]));
 input.site={...na,status:'configured',mode:'study_wide'};
 input.captureReview={...na,status:'configured',rules:{correction:'保留修订',locking:'审阅后锁定',unlocking:'保留原因',reviewResponsibility:'研究者',reviewIndependence:'not_required'}};
 const sections=normalizePolicySections(input,id.account,new Date()),contentHash=requestHash(sections);
 const policy=await tx.studyExecutionPolicyVersion.create({data:{...s,id:key(),protocolVersionId:protocol.id,versionNumber:1,status:'approved',sections,contentHash,createdBy:id.account,reviewedBy:id.account,reviewedAt:new Date()}});
 await tx.studyProtocolVersion.update({where:{id:protocol.id},data:{status:'executing',approvedPolicyVersionId:policy.id,approvedPolicyHash:contentHash,effectiveFrom:new Date()}});
 const plan=await tx.visitPlan.create({data:{...s,protocolVersionId:protocol.id,code:'BASELINE',name:'合成基线',sequence:1,anchor:'enrollment',targetDayOffset:0,windowBeforeDays:0,windowAfterDays:0}});
 await tx.visitRequirement.create({data:{...s,visitPlanId:plan.id,kind:'form_response',code:'FIXED',name:'合成表单',required:true,config:{formVersionId:form.id,allowedCaptureModes:['researcher']}}});
 return {s,owner,admin,sessions,materials,studyId};
}

function services(tx,tenant){
 const objects=new Map(),storage={put:async(k,b)=>objects.set(k,Buffer.from(b)),getBuffer:async k=>objects.get(k)};
 const sourceAccess=createMaterialAccess({ids:{tenant},load,transaction:(_u,fn)=>fn(tx)});
 const engine=createNativeResearchDataPreflight({load,require});
 const authority=createResearchDataImportAccess({authorizeRead:load('study-operations/formal-response-authority','authorizeFormalResponse')});
 const prisma={forTenant:()=>tx,withTenantTransaction:(_t,_g,_p,fn)=>fn(tx)};
 const studies=createResearchStudiesService({prisma,scope:{product:'researchhub',allowedTenantIds:[tenant]},
  lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),createResearchProject:()=>{throw Error('UNEXPECTED_PROJECT_CREATION');}});
 const imports=createResearchDataImports({studies,sourceAccess,authority,engine,storage,scopeKey,resolveTargetIds:()=>{throw Error('DIRECT_SELECTION_ONLY');},
  authorizeIngest:load('ingest/ingest-authorization','authorizeIngestInTransaction'),native:createResearchDataImportNative({load,authority})});
 const staging=createResearchDataStaging({access:sourceAccess,engine,storage,assertCancellation:assertSourcePreflightCancellableInTx});
 const {Controller}=bindResearchDataControllers({load,require,service:staging,imports:{service:imports},researchDataSourceAllowed:()=>true});
 return {staging,imports,sourceAccess,controller:new Controller()};
}
async function issueGrant(tx,{admin,owner,studyId,s,sessions}){
 await context(tx,s,admin);
 const grant=key(),auditId=key();
 await tx.auditLog.create({data:{...s,id:auditId,accountId:admin.accountId,action:'researchhub.data.access.grant',target:grant,meta:{scopeKey,syntheticOnly:true}}});
 await tx.$executeRawUnsafe("INSERT INTO rh_ai.research_data_import_access(id,tenant_id,study_id,study_group_id,research_project_id,account_id,source_study_group_id,source_research_project_id,source_session_id,scope_key,capabilities,granted_by,audit_id,expires_at) VALUES($1,$2,$3,$4,$5,$6,$4,$7,$8,$9,ARRAY['profile.create','visit.import','result.read'],$10,$11,now()+interval '1 hour')",
  grant,s.tenantId,studyId,s.studyGroupId,s.researchProjectId,owner.accountId,owner.researchProjectId,sessions[owner.accountId],scopeKey,admin.accountId,auditId);
 return grant;
}
async function enroll(tx,{admin,s},subjectId){
 await context(tx,s,admin);
 const principal={...admin,...s};
 for(const kind of ['screening','research_consent','data_use_consent']){
  await load('study-operations/participation-events','recordParticipationInTransaction')(tx,principal,s,subjectId,{kind,decision:'not_applicable',effectiveAt:new Date().toISOString(),evidence:'合成事务验证',reason:'无真实个人数据'});
 }
 const Operations=load('study-operations/study-operations.service','StudyOperationsService');
 await new Operations({},{}).enrollInTransaction(principal,{subjectId},tx,s.studyGroupId,s.researchProjectId);
 const visits=await tx.subjectVisit.findMany({where:{...s,subjectId}});
 assert.equal(visits.length,1);
 return visits[0].id;
}
async function updateGrant(tx,{admin,s},grant,subjectId,visitId){
 await context(tx,s,admin);
 const auditId=key();
 await tx.auditLog.create({data:{...s,id:auditId,accountId:admin.accountId,action:'researchhub.data.access.grant',target:grant,meta:{scopeKey,syntheticOnly:true}}});
 const objects={subjectIds:[subjectId],visitIds:[visitId]};
 assert.equal(await tx.$executeRawUnsafe('UPDATE rh_ai.research_data_import_access SET objects=$1::jsonb,version=version+1,audit_id=$2 WHERE id=$3 AND version=1',
  JSON.stringify(objects),auditId,grant),1);
}
async function paper(tx,f,u,access){
 const sid=f.materials[u.accountId],tenant=u.tenantId;
 const scope=load('common/deployment-scope','parseDeploymentScope')({DEPLOYMENT_ID:'test-p1',DEPLOYMENT_PRODUCT:'researchhub',ALLOWED_TENANT_IDS:tenant,DEFAULT_TENANT_ID:tenant,ENABLED_WORKER_KINDS:'knowledge-import'});
 const storage={putFile:async()=>{},remove:async()=>{}};
 const service=createSessionMaterials({access,inspectFile:load('knowledge/knowledge-file-policy','inspectKnowledgeImportFile'),
  startImport:()=>{},createOperations:(db,user)=>materialNativeOperations({tx:db,user,load,storage,scope})});
 const dir=mkdtempSync(resolve(tmpdir(),'p1-import-')),path=resolve(dir,'paper.md');
 try{
  writeFileSync(path,'# Synthetic paper for file recognition\n\n## Method\nAn artificial table included zero and false.\n\n## Results\nMissing cells remained missing. No real subjects were enrolled.\n');
  const file={path,originalname:'synthetic-study-paper.md',mimetype:'text/markdown',size:readFileSync(path).length};
  const body={requestKey:key(),file};
  const pending=await service.upload(u,sid,body);
  assert.equal(pending.state,'importing');
  assert.equal((await service.upload(u,sid,body)).id,pending.id);
  const [row]=await tx.$queryRawUnsafe('SELECT * FROM rh_ai.session_materials WHERE id=$1',pending.id);
  const base=await tx.knowledgeBase.findFirstOrThrow({where:{id:row.kb_id}});
  assert.equal(base.visibility,'private');assert.equal(base.ownerAccountId,u.accountId);
  assert.equal((await tx.knowledgeImportTask.findUniqueOrThrow({where:{id:row.import_task_id}})).status,'queued');
 }finally{rmSync(dir,{recursive:true,force:true});}
}
async function exercise(tx,f,actor){
 const {s,studyId,sessions}=f,u=f[actor],sid=sessions[u.accountId],code='TEST-'+actor;
 const {imports,staging,sourceAccess,controller}=services(tx,s.tenantId);
 await paper(tx,f,u,sourceAccess);
 async function preview(csv,filename='synthetic.csv',check){
  let buffer=Buffer.from(csv);
  if(filename.endsWith('.xlsx')){
   const XLSX=require('xlsx'),rows=csv.trimEnd().split('\n').map(row=>row.split(','));
   const book=XLSX.utils.book_new();
   XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),'合成访视');
   buffer=XLSX.write(book,{type:'buffer',bookType:'xlsx'});
  }
  const ref=await staging.upload(u,sid,{requestKey:key(),filename,buffer});
  const p=await staging.preview(u,sid,{requestKey:key(),files:[{id:ref.id,version:ref.version}]});
  check?.(p.result.files[0]);
  return {requestKey:key(),studyId,preflightId:p.id,preflightVersion:p.version};
 }
 const deny=promise=>assert.rejects(promise,{code:'DATA_IMPORT_PERMISSION_CHANGED',status:403});
 const headers='受试者编码,访视编码,体重(g),已完成,选填值,观察状态\n';
 async function rejected(body,status,code,pattern){
  await assert.rejects(controller.importPrepare({user:u},sid,body),e=>{
   const res=e.getResponse();
   assert.equal(e.getStatus(),status);assert.equal(res.code,code);
   assert.match(res.message,pattern);assert(!res.message.includes('TEST-'));
   if(status===403)assert.doesNotMatch(res.message,/第\d+列/);
   else console.log(JSON.stringify({actor,code,message:res.message}));
   return true;
  });
 }
 const invalid=await preview(headers+'\n'+code+',BASELINE,不适用,否,,有\n');
 const profile=await preview('受试者编码,备注\n'+code+',synthetic\n');
 let grant;
 if(actor==='owner'){
  await deny(imports.prepare(u,sid,profile));
  await rejected(invalid,403,'DATA_IMPORT_PERMISSION_CHANGED',/授权/);
  grant=await issueGrant(tx,f);
 }
 const first=await imports.prepare(u,sid,profile);
 assert.equal(first.mode,'subjects');assert.equal(first.state,'planned');
 assert.equal(await tx.subject.count({where:s}),actor==='owner'?0:1);
 async function confirm(plan){
  const run=()=>imports.confirm(u,sid,plan.id,{version:plan.version,hash:plan.hash});
  const res=await run();assert.equal(res.state,'committed');
  assert.deepEqual(await run(),res);
  assert.deepEqual((await imports.receipt(u,sid,plan.requestKey)).item,res);
  return res.receipt;
 }
 const subject=(await confirm(first)).subjects[0];
 assert(subject.created);
 const subjectId=subject.id,visitId=await enroll(tx,f,subjectId);
 const captureTarget={studyId,subjectId,visitId};
 if(grant)await updateGrant(tx,f,grant,subjectId,visitId);
 await rejected({...invalid,captureTarget},409,'DATA_IMPORT_INVALID_ROWS',/第3行第3列.*不适用/);
 const units=await preview(headers.replace('(g)','(cm)')+code+',BASELINE,120,否,,有\n','units.xlsx');
 await rejected({...units,captureTarget},409,'DATA_IMPORT_UNIT_REQUIRED',/第3列表头.*单位/);
 const missing=await preview(headers+code+',BASELINE,,否,,有\n');
 await rejected({...missing,captureTarget},409,'DATA_IMPORT_INVALID_ROWS',/第2行第3列.*必填/);
 const range=await preview(headers+'\n'+code+',BASELINE,501000,否,,有\n','range.xlsx');
 await rejected({...range,captureTarget},409,'DATA_IMPORT_INVALID_ROWS',/第3行第3列.*范围/);
 const data=code+',BASELINE,'+(actor==='owner'?'0,否,,不适用':'2500,true,0,')+'\n';
 const doubled=await preview(headers+data+data,'duplicate.csv',file=>{
  assert.equal(file.rejectedRows,1);assert.equal(file.exceptions[0].rowNumber,3);
  assert(file.exceptions[0].issues.includes('DUPLICATE_SUBJECT_VISIT'));
 });
 await assert.rejects(imports.prepare(u,sid,doubled),{code:'DATA_IMPORT_INVALID_ROWS'});
 const visit={...await preview(headers+data,actor==='owner'?'file.xlsx':'file.csv'),captureTarget};
 const plan=await imports.prepare(u,sid,visit);
 assert.equal(plan.mode,'visit_form');assert.equal(plan.state,'planned');
 assert.equal(plan.summary.transforms.find(t=>t.targetKey==='weight').targetUnit,'kg');
 const receipt=await confirm(plan);
 assert.equal(receipt.visits.length,1);
 const ref=receipt.visits[0].ref;
 const row=await tx.formResponse.findFirstOrThrow({where:{...s,id:ref.responseId}});
 assert.equal(ref.revisionNo,1);
 const expected=actor==='owner'?{weight:0,completed:false,extra:null,state:'not_applicable'}:{weight:2.5,completed:true,extra:0,state:null};
 assert.deepEqual(row.answers,expected);
 const analysis=await imports.analysis(u,sid,plan.id);
 const field=k=>analysis.fields.find(x=>x.key===k);
 assert.equal(field('weight').numeric.max,expected.weight);
 assert.equal(field('completed').boolean.falseCount,Number(!expected.completed));
 assert.equal(field('extra').missing,Number(expected.extra===null));
 assert.equal(field('state').missing,Number(expected.state===null));
 const duplicate={...await preview(headers+data),captureTarget};
 await rejected(duplicate,409,'DATA_IMPORT_INVALID_ROWS',/第2行.*已有录入/);
 assert.equal(await tx.formResponse.count({where:s}),actor==='owner'?1:2);
 await context(tx,u,u);
 assert.equal(await tx.knowledgeBase.count({where:{tenantId:s.tenantId,ownerAccountId:u.accountId}}),1);
 assert.equal(await tx.knowledgeImportTask.count({where:{tenantId:s.tenantId}}),actor==='owner'?1:2);
 console.log(JSON.stringify({actor,queuedPrivateMaterial:true,answer:row.answers,storedRevision:ref.revisionNo,replay:true,duplicate:'rejected'}));
}

test('P1 ordinary researcher with current grant and native admin import fixed synthetic visit and replay in rollback',async()=>{
 assert.equal((await assertFixtureTarget(env)).databaseName,'wp01_test_full_baseline');
 const prefix=validateFixtureConfig(env).runId+'__p1i_'+randomUUID().slice(0,8);
 const rollback=Symbol('p1-rollback');
 try{
  await withFixtureTransaction(env,'direct',async tx=>{
   const f=await fixture(tx,prefix);
   await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
   for(const actor of ['owner','admin'])await exercise(tx,f,actor);
   throw rollback;
  });
  assert.fail('expected rollback');
 }catch(e){if(e!==rollback)throw e;}
 const tenant=await withFixtureTransaction(env,'direct',tx=>tx.tenant.findUnique({where:{id:prefix+'_tenant'}}),{readOnly:true});
 assert.equal(tenant,null);
});
