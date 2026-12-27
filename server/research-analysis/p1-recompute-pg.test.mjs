import assert from 'node:assert/strict';
import test from 'node:test';
import {reportProfile} from '../research-assets/report-ai-scope.mjs';
import {fragmentReport} from '../research-assets/report-ai-search.mjs';
import {selectReportEvidence,selectInterpretationEvidence} from '../research-assets/report-ai-generation.mjs';
import {reportManuscript} from '../../src/report-manuscript.js';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {approveNewAnalysisFixtureAccount} from './analysis-admission-fixture.mjs';
import {createT15AnalysisFixture} from './t15-analysis-fixture.mjs';
import {createResearchStudiesService} from '../research-studies/commands.mjs';
import {setContext} from '../research-studies/repository.mjs';
import {createCorrectionImpactService} from '../research-capture/correction-impact.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {runtimeAnalysisFactory} from '../research-runtime/analysis.mjs';
import {createAgentPaired} from '../research-runtime/agent-paired.mjs';
import {createRuntimeChatController} from '../research-runtime/chat.mjs';
import {createStudyLookup,stageLocalConditions} from '../research-runtime/study-conditions.mjs';
import {assertHubAgent} from '../hub-sources/visible-repository.mjs';
import {readMethodsCurrent} from '../../src/formal-methods-read.js';
import {pairedVersions} from '../../src/paired-analysis.js';

const withMaterial=process.env.RH_PAIR_MATERIAL==='1';
const withAssets=withMaterial||process.env.RH_PAIR_PRIVATE==='1';
const {load,require}=runtimeDependencies();
const native=(file,name)=>load('study-operations/'+file,name);
const assign=native('formal-response-assignment','assignVisitFormInTransaction');
const write=native('formal-response-commands','writeAnswersInTransaction');
const review=native('formal-response-review','reviewFormalResponseInTransaction');
const StudyOperations=native('study-operations.service','StudyOperationsService');
const lock=load('common/worker-publication','lockAuthorizationMutation');
const code=e=>e.getResponse?.().code??e.code;

async function setupActors(tx,f){
 const {id,scope}=f,tenantId=id.tenant,agentId=tenantId+'-kb-research';
 await approveNewAnalysisFixtureAccount(tx,f);
 const account=await tx.account.create({data:{tenantId,username:'paired',displayName:'Synthetic analyst',passwordHash:'synthetic-only',role:'researcher'}});
 const role=await tx.permissionRole.create({data:{tenantId,key:'researcher',name:'Synthetic researcher',menuPermissions:['workbench','artifacts',...(withAssets?['knowledge']:[])],buttonPermissions:['data.analyze','chat.use','artifact.create','artifact.read',...(withAssets?['artifact.edit']:[])]}});
 await tx.studyGroupMembership.create({data:{tenantId,studyGroupId:id.group,accountId:account.id,roleId:role.id}});
 await tx.researchProjectMembership.create({data:{...scope,accountId:account.id,roleKey:'researcher'}});
 if(withAssets){
  const project=await tx.researchProject.create({data:{id:id.project+'-target',tenantId,studyGroupId:id.group,code:'TARGET',name:'后续合成研究'}});
  await tx.researchProjectMembership.create({data:{...scope,researchProjectId:project.id,accountId:account.id,roleKey:'researcher'}});
 }
 await approveNewAnalysisFixtureAccount(tx,f,account.id);
 await tx.tenantFeatureEntitlement.create({data:{tenantId,featureKey:'research_methods_worker',enabled:true}});
 await tx.agent.create({data:{id:agentId,tenantId,key:'synthetic-analysis',type:'research',name:'Synthetic',opencodeRoot:'test-only'}});
 await tx.agentAccess.create({data:{tenantId,agentId,accountId:account.id,scopeKey:account.id,enabled:true}});
 const skill=await tx.skill.create({data:{tenantId,key:'descriptive-statistics',name:'Synthetic descriptive',kind:'quality_alert',intent:'Synthetic paired descriptive test',
  backend:{lib:'research-methods-worker',call:'descriptive-statistics',executorKey:'descriptive-statistics',operatorVersion:'descriptive-v1',runtime_state:'ready'},
  ioContract:{},rules:{llm_forbidden:true,auto_repair:'forbidden',analysis_basis_required:true,review_policy:'methodologist_or_pi_review'},onViolation:{},status:'published',version:1}});
 await tx.skillAssignment.create({data:{tenantId,skillId:skill.id,agentId,scopeKey:'*',enabled:true}});
 return {agentId,analyst:{...scope,accountId:account.id,role:'researcher',isTenantAdmin:false,authVersion:account.authVersion}};
}

async function visits(tx,f){
 const {scope,id}=f;
 const later=await tx.visitPlan.create({data:{...scope,protocolVersionId:id.protocol,code:'RECHECK',name:'合成复查',sequence:2}});
 await tx.visitRequirement.create({data:{...scope,visitPlanId:later.id,kind:'form_response',code:'FORM',name:'合成观察记录',required:true,config:{formVersionId:id.form}}});
 for(const subject of f.subjects){
  const now=new Date();
  subject.later=(await tx.subjectVisit.create({data:{...scope,subjectId:subject.subjectId,enrollmentId:subject.enrollmentId,visitPlanId:later.id,protocolVersionId:id.protocol,status:'planned',scheduleState:'scheduled',anchorAt:now,targetDate:now,windowStart:now,windowEnd:now}})).id;
 }
}

async function approveAndLock(tx,{scope,user},assignment,saved,key){
 const checked=await review(tx,user,scope,assignment,{requestKey:key+'-check',expectedVersion:saved.version,expectedRef:saved.ref,kind:'review_approved'});
 return review(tx,user,scope,assignment,{requestKey:key+'-lock',expectedVersion:checked.version,expectedRef:saved.ref,kind:'lock'});
}

async function collect(tx,f,prisma,prefix){
 const {scope,id,user}=f,ops=new StudyOperations(prisma);
 let first;
 for(const [i,subject] of f.subjects.entries())for(const [j,visit] of [subject.visitId,subject.later].entries()){
  const key=prefix+'-'+i+'-'+j;
  await ops.updateVisitInTransaction(tx,user,visit,{status:'in_progress',expectedVersion:0},id.group,id.project);
  const a=await assign(tx,user,scope,visit,id.form);
  const answers={value:j?[2,3,4][i]:[0,4,2][i],completed:true,optional_value:j?[0,2,null][i]:[0,null,1][i]};
  const saved=await write(tx,user,scope,a.id,{requestKey:key+'-submit',expectedVersion:0,kind:'submit',answers});
  const locked=await approveAndLock(tx,f,a.id,saved,key);
  if(!i&&!j)first={assignment:a.id,ref:saved.ref,version:locked.version,answers};
  await ops.completeVisitInTransaction(tx,user,visit,{expectedVersion:1},id.group,id.project);
 }
 return first;
}

// Only the network hop is replaced. Run the deployed worker's dispatch and
// response checks on the exact job payload, without opening a listener.
function methodTransport(calls){
 return (file,name)=>{
  const service=load(file,name);
  if(name!=='ResearchMethodWorkerClient')return service;
  return class extends service{
   constructor(options){
    super({...options,fetchImpl:async(_url,{body})=>{
     calls.push(JSON.parse(body).executorKey);
     const [status,result]=JSON.parse(execFileSync('python3',['-B','-c','import json,sys;from serve import execute_job;print(json.dumps(execute_job(json.load(sys.stdin))))'],{
      cwd:fileURLToPath(new URL('../../services/research-methods/',import.meta.url)),env:{PATH:process.env.PATH,LANG:'C.UTF-8'},input:body,timeout:3000}));
     return Response.json(result,{status});
    }});
   }
  };
 };
}

async function openQuestion(tx,{scope,prisma,agentId,analyst,getAgentAnalysis}){
 const {tenantId,studyGroupId,researchProjectId,accountId}=analyst;
 const owner={tenantId,studyGroupId,researchProjectId,accountId};
 const session=await tx.session.create({data:{...owner,agentId,channel:'knowledge',contextKey:'hub:lingshu-xinyu:conversation:'+randomUUID()}});
 const sessionId=session.id,requestKey=randomUUID(),text='请用本课题已批准的配对统计计划比较基线与复查的变化。';
 const question=await tx.message.create({data:{tenantId,sessionId,role:'user',content:text}});
 const job=await tx.knowledgeChatJob.create({data:{...owner,sessionId,requestKey,text,userMessageId:question.id,payload:{kbIds:[]},roleSnapshot:analyst.role}});
 assert.equal(await stageLocalConditions(tx,analyst,job,{requestKey,text},agentId),true);
 const stored=await tx.knowledgeChatJob.findUnique({where:{id:job.id}});
 assert.equal(stored.status,'completed');
 assert.equal(stored.payload.networkIntent.enabled,false);
 const authorize=(principal,db=tx)=>assertHubAgent({db,principal,tenantId,hubKey:'lingshu-xinyu'});
 const studyLookup=createStudyLookup({prisma,config:{scope},lock,load,authorize,agentId});
 const chat={agentId,studyLookup,requireReady:authorize,paired:createAgentPaired({getAgentAnalysis}),
  sessions:new (load('sessions/sessions.service','SessionsService'))(prisma)};
 const Controller=createRuntimeChatController({require,load,getChat:()=>chat});
 const controller=new Controller(),messageId=stored.assistantMessageId,req={user:analyst};
 await assert.rejects(controller.inspectPaired(req,sessionId,question.id),e=>e.getStatus()===403);
 return {
  list:()=>controller.inspectPaired(req,sessionId,messageId),
  check:snapshotId=>controller.inspectPaired(req,sessionId,messageId,{snapshotId}),
  start:(snapshotId,confirmed)=>controller.startPaired(req,sessionId,messageId,{},{snapshotId,confirmed})
 };
}

async function chart({analyst,studyId,analysis,runs},ids){
 return readMethodsCurrent({studyId,ids,request:async path=>{
  assert(path.includes('/runs/'+ids.runId));
  const result=path.endsWith('/capabilities')?await runs.capabilities(analyst,studyId,ids.runId):await runs.read(analyst,studyId,ids.runId);
  return JSON.parse(JSON.stringify(result));
 },async readSource(planId,snapshotId){
  const source=await analysis.readSnapshot(analyst,studyId,snapshotId);
  const plan=await analysis.readPlan(analyst,studyId,planId);
  return JSON.parse(JSON.stringify({...source,plan}));
 }});
}

async function cycle(ctx,round){
 const {f,prefix,analysis,runs,reports,planId,ai,analyst,calls,record}=ctx,{scope,user,studyId}=f;
 const key=prefix+'-r'+round;
 const scoped=fn=>ctx.prisma.withTenantTransaction(scope.tenantId,scope.studyGroupId,scope.researchProjectId,fn);
 const preview=await analysis.preview(user,studyId,planId);
 const {snapshotId}=await analysis.release(user,studyId,planId,{requestKey:key+'-release',previewHash:preview.manifestHash,reason:'Synthetic paired data checked'});
 const choices=await ai.list(),ready=await ai.check(snapshotId);
 assert(choices.plans[0].snapshots.some(s=>s.snapshotId===snapshotId));
 assert.equal(ready.status,'ready');
 await assert.rejects(ai.start(snapshotId,false),e=>e.getStatus()===400);
 assert.equal(await scoped(db=>db.researchMethodRun.count({where:scope})),round-1);
 const submitted=await ai.start(snapshotId,true),{jobId}=submitted;
 assert(jobId);
 assert.equal((await ai.start(snapshotId,true)).jobId,jobId);
 let state;
 for(let i=0;i<260;i++){
  const [row]=await scoped(db=>db.$queryRaw`SELECT status,error_code,compute_attempt FROM rh_analysis.execution_job WHERE id=${jobId}`);
  if(state?.status!==row?.status)console.log("job",row,calls);
  state=row;
  if(!['queued','running','recovering'].includes(row.status))break;
  await delay(75);
 }
 assert.deepEqual(state,{status:'completed',error_code:null,compute_attempt:1});
 const result=await ai.check(snapshotId),{runId}=result,ids={planId,snapshotId,runId};
 assert.equal(result.jobId,jobId);assert.equal(result.status,'completed');
 assert.equal(result.reviewStatus,'pending_review');
 assert.equal(result.results[0].change.mean,round===1?1:1/3);
 assert.equal(result.results[1].change.observed,1);
 assert.equal(result.results[1].change.missing,2);
 assert.doesNotMatch(JSON.stringify(result),/subjectId|assignmentId|responseId|manifest|"rows"/);
 assert.deepEqual(await ai.start(snapshotId,true),result);
 assert.equal(await scoped(db=>db.researchMethodRun.count({where:scope})),round);
 assert.deepEqual(calls,Array(round).fill('descriptive-statistics'));
 const current=await chart(ctx,ids);
 assert.equal(current.resultValid,true,current.sourceError);
 const values=current.pairedPlots.map(p=>p.rows.map(r=>[r.baseline.value,r.followup.value,r.change]));
 assert.deepEqual(values,[[round===1?[0,2,2]:[2,2,0],[4,3,-1],[2,4,2]],[[0,0,0],[null,2,null],[1,null,null]]]);
 assert.equal(current.capabilities.capabilities.canReview,false);
 const reviewed=await runs.review(user,studyId,runId,{requestKey:key+'-review',conclusion:'confirmed',comment:'Checked differences and missing pairs against original visits'});
 assert.equal(reviewed.status,'completed');
 const confirmed=await ai.check(snapshotId);
 assert.equal(confirmed.reviewStatus,'confirmed');
 const report=await reports.preview(analyst,studyId,{runId});
 const body={requestKey:key+'-report',runId,previewHash:report.previewHash};
 const created=await reports.create(analyst,studyId,body);
 assert.equal(created.status,'in_review');
 assert.deepEqual(await reports.create(analyst,studyId,body),created);
 const {artifactId}=created;
 const persisted=await reports.read(analyst,studyId,artifactId);
 assert.equal(persisted.contentHash,report.contentHash);
 assert.match(persisted.contentMd,/复查减基线/);
 const reportCheck=await reports.review(user,studyId,artifactId,{requestKey:key+'-report-check',versionNo:1,decision:'approved',reason:'Independently checked paired report and current evidence'});
 assert.equal(reportCheck.status,'approved');
 const published=await reports.release(user,studyId,artifactId,{requestKey:key+'-publish',versionNo:1,reason:'Independent review verified against paired source'});
 assert.equal(published.status,'released');
 const delivered=await reports.read(analyst,studyId,artifactId);
 assert.equal(delivered.contentMd,persisted.contentMd);
 assert.equal(delivered.contentHash,report.contentHash);
 const nativeReport=await scoped(db=>reports.readForAssetInTransaction(db,analyst,scope,studyId,artifactId));
 const profile=reportProfile(nativeReport);
 assert.deepEqual(profile,{kind:'paired',tableCount:6});
 const parts=fragmentReport(delivered.contentMd,delivered.contentHash);
 for(const select of [selectReportEvidence,selectInterpretationEvidence]){
  for(const name of ['观察值','可选观察值','','观察值和可选观察值']){
   const selected=select('请解释'+name+'配对变化的均值',parts,{reportProfile:profile});
   if(!name||name.includes('和'))assert.equal(selected.status,'no_evidence');
   else{
    assert.equal(selected.status,'ready');
    assert.equal(selected.evidence.length,1);
    assert(selected.evidence[0].headingPath[0].startsWith(name+' · 配对变化'));
   }
  }
 }
 // The browser receives ISO timestamps, not the raw Prisma Date instances.
 const manuscript=await reportManuscript(JSON.parse(JSON.stringify(delivered)),{studyId,artifactId});
 assert(manuscript);
 assert.equal(manuscript.methods.length,2);
 assert.equal(manuscript.results.length,6);
 for(const part of [...manuscript.methods,...manuscript.results]){
  assert.equal(part.quote,delivered.contentMd.split('\n').slice(part.startLine-1,part.endLine).join('\n'));
 }
 const bodyExport={requestKey:key+'-export',versionNo:1,format:'docx'};
 const job=await reports.export(user,studyId,artifactId,bodyExport);
 assert.deepEqual(await reports.export(user,studyId,artifactId,bodyExport),job);
 assert.equal((await reports.processExport(user,studyId,job.jobId)).status,'ready');
 const download=await reports.download(user,studyId,job.jobId);
 assert.equal(download.buffer.subarray(0,2).toString(),'PK');
 assert(download.buffer.length>1000);
 record.rounds.push({delivered,profile,manuscript,exportBytes:download.buffer.length,choices,ready,submitted,confirmed,plots:current.pairedPlots,manifestHash:current.source.basis.manifestHash,
  artifactId,approvedReport:reportCheck.reviewId,contentHash:report.contentHash});
 console.log({round,deltas:values[0].map(v=>v[2]),mean:result.results[0].change.mean,worker:calls.length,reviewed:reviewed.status,report:reportCheck.status});
 return {...ids,jobId,artifactId,exportJobId:job.jobId,hash:report.contentHash};
}

async function correctAndCheck(ctx,target,old){
 const {prefix,f,ai,analysis,reports}=ctx;
 const {user,studyId,scope}=f;
 const impact=createCorrectionImpactService({studies:ctx.studies,cursorSecret:prefix,core:{
  authorize:native('formal-response-authority','authorizeFormalResponse'),
  readAssignment:native('formal-response-query','readFormalResponseInTransaction'),
  readVisit:native('formal-response-visits','readFormalVisitInTransaction')
 }});
 const affected=async kind=>(await impact.read(user,studyId,target.assignment,{kind})).items;
 for(const kind of ['analysis','report']){
  const [original]=await affected(kind);
  assert.equal(original.snapshotId,old.snapshotId);
  assert.equal(original.sourceChanged,false);
 }
 await ctx.studies.withResearchStudyTransaction(user,studyId,'read',async db=>{
  await setContext(db,user,scope.studyGroupId,scope.researchProjectId);
  const unlocked=await review(db,user,scope,target.assignment,{requestKey:prefix+'-unlock',kind:'unlock',expectedVersion:target.version,expectedRef:target.ref,reason:'Verified synthetic correction'});
  const saved=await write(db,user,scope,target.assignment,{requestKey:prefix+'-correct',kind:'correct',expectedVersion:unlocked.version,expectedRef:target.ref,
  answers:{...target.answers,value:2},reason:'Correct first synthetic baseline observation from 0 to 2'});
  await approveAndLock(db,f,target.assignment,saved,prefix+'-corrected');
  const visit=await native('formal-response-visits','readFormalVisitInTransaction')(db,user,scope,f.subjects[0].visitId);
  assert.equal(visit.completionIntegrity,'requires_review');
  const rechecked=await native('formal-visit-evidence','reverifyCompletedVisitInTransaction')(db,user,scope,visit.id,{expectedVersion:visit.version,reason:'Reviewed corrected baseline'});
  assert.equal(rechecked.completionIntegrity,'current');
 });
 for(const action of [
  ()=>reports.download(user,studyId,old.exportJobId),
  ()=>ai.check(old.snapshotId),()=>ai.start(old.snapshotId,true),()=>analysis.readSnapshot(user,studyId,old.snapshotId),
  ()=>reports.preview(user,studyId,{runId:old.runId}),()=>reports.read(user,studyId,old.artifactId),
  ()=>reports.release(user,studyId,old.artifactId,{requestKey:prefix+'-stale-release',versionNo:1,reason:'Stale report must not release'})
 ])await assert.rejects(action,e=>{ctx.record.rejected.push({status:e.status??e.getStatus?.(),code:code(e)});return code(e)==='ANALYSIS_BASIS_STALE';});
 if(ctx.checkStale)await ctx.checkStale();
 const stale=await chart(ctx,old);
 assert.equal(stale.resultValid,false);assert.equal(stale.pairedPlots,undefined);
 if(withAssets){
  assert.equal(ctx.record.citation.staleDenied,true);
  await ctx.prisma.withTenantTransaction(scope.tenantId,scope.studyGroupId,scope.researchProjectId,async db=>{
   const where={tenantId:scope.tenantId};
   assert.equal(await db.usageRecord.count({where}),0);
   assert.equal(await db.tokenQuotaReservation.count({where}),0);
  });
  return;
 }
 const corrected=await cycle(ctx,2);
 for(const key of ['jobId','snapshotId','runId','artifactId','hash'])assert.notEqual(old[key],corrected[key]);
 for(const kind of ['analysis','report']){
  const items=await affected(kind);
  ctx.record[kind]=items;
  assert.equal(items.length,2);
  for(const [r,stale] of [[old,true],[corrected,false]]){
   const item=items.find(v=>v.snapshotId===r.snapshotId);
   assert.equal(item.sourceChanged,stale);
   if(kind==='report')assert.equal(item.artifactId,r.artifactId);
   else assert.equal(item.runCount,1);
  }
 }
 const list=await reports.list(ctx.analyst,studyId);
 assert.equal(list.items.find(item=>item.artifactId===old.artifactId)?.analysisState,'blocked');
 assert.equal(list.items.find(item=>item.artifactId===corrected.artifactId)?.analysisState,'current');
 await ctx.prisma.withTenantTransaction(scope.tenantId,scope.studyGroupId,scope.researchProjectId,async db=>{
  assert.equal(await db.researchArtifact.count({where:scope}),2);
  assert.equal(await db.researchArtifactReview.count({where:scope}),2);
  const where={tenantId:scope.tenantId};
  assert.equal(await db.usageRecord.count({where}),0);
  assert.equal(await db.tokenQuotaReservation.count({where}),0);
  const counts={'formal_response_correct':1,'study_visit_completion_reverify':1,'researchhub.analysis.job.dispatch':2,'research_method_run_publish':2};
  const events=await db.auditLog.findMany({where:{...scope,action:{in:Object.keys(counts)}},select:{action:true,target:true}});
  for(const [action,n] of Object.entries(counts))assert.equal(events.filter(e=>e.action===action).length,n,action);
  ctx.record.events=events;
  console.log('Old report blocked, current report verified. No usage or token reservations.',counts);
 });
}

// The native job consumer takes wp01:official until rollback. Run only in a coordinated local window.
test(withAssets?'PG private citation: independent review, save, reopen and deny after correction':'same PG study: scoped chat -> paired job -> charts -> correction invalidation -> new release and report',{
 skip:process.env.RH_PAIRED_PG_WINDOW==='explicit'?false:'Requires a local PG window for the native authorization lock'
},async()=>{
 const root=process.env.RH_TEST_WORKSPACE_ROOT||fileURLToPath(new URL('../../../',import.meta.url));
 const {loadFixtureInput}=await import(resolve(root,'app/server/scripts/wp01/local-config.mjs'));
 const {assertFixtureTarget,validateFixtureConfig,withFixtureTransaction,fixtureClient,checkFixtureIdentity,readFixtureIdentity}=await import(resolve(root,'app/server/scripts/wp01/fixture-guard.mjs'));
 const {env}=loadFixtureInput(resolve(root,'.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json'));
 const cfg=validateFixtureConfig(env),record={rounds:[],rejected:[]};
 const prefix=cfg.runId+'__pair25_'+randomUUID().slice(0,8);
 assert(['localhost','127.0.0.1','[::1]'].includes(new URL(cfg.directUrl).hostname));
 assert.equal(cfg.databaseName,'wp01_test_full_baseline');
 await assertFixtureTarget(env);
 const client=fixtureClient(cfg.directUrl),rollback=Error('PAIR25_ROLLBACK');
 try{await client.$transaction(async tx=>{
  await tx.$executeRawUnsafe('SET LOCAL statement_timeout = 10000');
  checkFixtureIdentity(cfg,'direct',await readFixtureIdentity(tx));
  const f=await createT15AnalysisFixture(tx,prefix),{id,user,studyId}=f;
  const {analyst,agentId}=await setupActors(tx,f);
  const targetUser={...analyst,researchProjectId:id.project+'-target'};
  const targetId=withAssets?await (await import('./p2-asset-fixture.mjs')).createTarget(tx,targetUser,agentId):null;
  await visits(tx,f);
  await setContext(tx,user,id.group,id.project);
  await tx.$executeRawUnsafe('SET LOCAL ROLE aisci_app');
  checkFixtureIdentity(cfg,'app',await readFixtureIdentity(tx));
  const scope={product:'researchhub',allowedTenantIds:[id.tenant],deploymentId:prefix,enabledWorkerKinds:[]};
  const calls=[];
  // A single physical test transaction holds all application writes and the
  // worker's leases. Serialize consumer and API work on that one connection.
  let lane=Promise.resolve();
  const prisma={forTenant(tenant,group,project){
   const read=(table,op='findFirst')=>({[op]:query=>this.withTenantTransaction(tenant,group,project,db=>db[table][op](query))});
   return {session:read('session'),researchMethodRun:read('researchMethodRun'),researchMethodReview:read('researchMethodReview','findMany')};
  },withTenantTransaction(tenant,group,project,fn){
   assert.equal(tenant,id.tenant);
   const pending=lane.then(async()=>{
    await tx.$executeRaw`SELECT set_config('app.tenant_id',${tenant},true),set_config('app.study_group_id',${group??''},true),set_config('app.research_project_id',${project??''},true)`;
    return fn(tx);
   });
   lane=pending.catch(()=>{});
   return pending;
  }};
  const studies=createResearchStudiesService({prisma,scope,lockAuthorization:lock,createResearchProject:()=>{throw Error('unexpected creation');}});
  // Keep the renderer, access checks and native export jobs. The byte store
  // lives only for this rollback fixture and never touches a real bucket.
  const blobs=new Map();
  const storage={available:true,put:async(k,b)=>blobs.set(k,Buffer.from(b)),getBuffer:async k=>Buffer.from(blobs.get(k)),remove:async k=>blobs.delete(k)};
  const runtime=runtimeAnalysisFactory({prisma,scope,storage,reportExportEnabled:true,load:methodTransport(calls),env:{RESEARCH_METHODS_WORKER_URL:'http://isolated.invalid',RESEARCH_METHODS_WORKER_TOKEN:randomUUID()}});
  const services=runtime.create(studies),{analysis,jobLifecycle}=services;
  const target=await collect(tx,f,prisma,prefix);
  const definition={schemaVersion:'t15-synthetic-plan-v1',dataClassification:'synthetic',purposeKey:'synthetic-research-only',
   method:'descriptive',statisticalUnit:'subject',protocolVersionId:id.protocol,visitCode:'BASELINE',pairedVisitCode:'RECHECK',
   subjectIds:f.subjects.map(s=>s.subjectId).reverse(),variables:f.schema.fields.slice(0,2).map(v=>({key:v.key,fieldKey:v.key,formVersionId:id.form,valueType:v.type,unit:null})),
   ...pairedVersions,reason:'Synthetic paired descriptive plan'};
  const {planId}=await analysis.submitPlan(user,studyId,{requestKey:prefix+'-plan',definition});
  await setContext(tx,analyst,id.group,id.project);
  const ai=await openQuestion(tx,{scope,prisma,agentId,analyst,getAgentAnalysis:runtime.getAgentAnalysis});
  assert.deepEqual((await ai.list()).plans,[]);
  await analysis.reviewPlan(user,studyId,planId,{requestKey:prefix+'-approve',expectedSequence:0,decision:'approved',reason:'Reviewed paired scope'});
  const approved=await ai.list();
  assert.equal(approved.plans[0].planId,planId);assert.deepEqual(approved.plans[0].snapshots,[]);
  const ctx={tx,prisma,f,prefix,record,studies,withMaterial,target:targetUser,targetId,analyst,studyId,planId,calls,ai,...services};
  try{
   await jobLifecycle.start();
   const original=await cycle(ctx,1);
   if(withAssets){
    const {checkPrivateAsset}=await import('./p2-asset-fixture.mjs');
    ctx.checkStale=await checkPrivateAsset(ctx,original.artifactId);
   }
   await correctAndCheck(ctx,target,original);
  }finally{await jobLifecycle.stop();}
  throw rollback;
 },{maxWait:8000,timeout:240000});assert.fail('Transaction must roll back');}
 catch(e){if(e!==rollback)throw e;}
 finally{await client.$disconnect();}
 await withFixtureTransaction(env,'direct',async tx=>{
  assert.equal(await tx.tenant.count({where:{id:prefix+'_tenant'}}),0);
 },{readOnly:true});
 if(process.env.RH_PAIR_EVIDENCE){
  mkdirSync(process.env.RH_PAIR_EVIDENCE,{recursive:true});
  writeFileSync(resolve(process.env.RH_PAIR_EVIDENCE,'paired-synthetic.json'),JSON.stringify(record,null,2));
 }
});
