import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecutionJobConsumer,executionJobConsumerRepository} from './execution-job-consumer.mjs';
import {runtimeDependencies} from "../research-runtime/dependencies.mjs";
const {load}=runtimeDependencies();
const hash=load('research-methods/data-quality-release-policy','canonicalManifestHash');
const createDescriptiveJobCapabilityIssuer=load('research-methods/descriptive-job-contract','createDescriptiveJobCapabilityIssuer');
const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'},actor={...scope,accountId:'actor',authVersion:0};
const operator={agentId:'agent',skillId:'skill',skillKey:'descriptive-statistics',skillVersion:1,executorVersion:'descriptive-v1',configurationHash:'a'.repeat(64)};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
const clone=structuredClone;
function job(id='job',branch='ordinary'){
 const nativeKey='original-method-key',targets=(branch==='ordinary'?['ordinary']:['slice-1','slice-2']).map(targetId=>{const snapshotId=branch==='ordinary'?'snapshot':targetId+'-snapshot';return{targetId,...(branch==='full'?{sliceId:targetId}:{}),snapshotId,methodKey:branch==='ordinary'?nativeKey:'analysis-job-native-slice-'+hash({studyId:'study',actor:'actor',requestKey:nativeKey,snapshotId}),runId:null,inputHash:null};});
 return{id,tenant_id:'tenant',study_group_id:'group',research_project_id:'project',study_id:'study',deployment_id:'deployment',actor_id:'actor',actor_auth_version:0,status:'queued',lease_generation:0,compute_attempt:0,lease_token:null,lease_owner:null,lease_expires_at:null,heartbeat_at:null,cancellation_id:null,branch,snapshot_id:'snapshot',plan_id:'plan',review_id:'review',manifest_hash:'b'.repeat(64),operator_ref:operator,operator_hash:hash(operator),native_create_key:nativeKey,checkpoint:{version:1,runGroupId:null,targets,pending:null,finishedClaimIds:[]},error_code:null,terminal_at:null};
}
function fixture(rows=[job()]){
 const h={now:Date.parse('2026-11-18T02:00:00Z'),sequence:0,discovered:[],timers:new Map(),state:{jobs:clone(rows),audits:[],runs:{},sessions:[],operations:[],nativeWrites:0,oldJobs:Array.from({length:591},(_,id)=>({id,status:id<155?'queued':'completed'}))},contexts:[],stamps:0};
 let tail=Promise.resolve();
 h.transaction=fn=>{const result=tail.then(async()=>{const tx={state:clone(h.state),stamp:String(++h.stamps),backendPid:'42'};try{const value=await fn(tx);h.state=tx.state;return value;}catch(e){throw e;}});tail=result.catch(()=>{});return result;};
 const repo={
  discover:async(_prisma,tenant,deployment,limit)=>{h.discovered.push({tenant,deployment,limit});return h.state.jobs.filter(r=>r.tenant_id===tenant&&r.deployment_id===deployment&&['queued','running','recovering','cancelling'].includes(r.status)&&(!r.lease_expires_at||+new Date(r.lease_expires_at)<=h.now)).slice(0,limit).map(r=>({job_id:r.id,tenant_id:r.tenant_id,study_group_id:r.study_group_id,research_project_id:r.research_project_id,study_id:r.study_id,actor_id:r.actor_id,actor_auth_version:r.actor_auth_version,status:r.status}));},
  lock:async(tx,s,id)=>{assert.deepEqual(s,scope);return tx.state.jobs.find(r=>r.id===id)??null;},
  read:async(tx,s,id)=>{assert.deepEqual(s,scope);return tx.state.jobs.find(r=>r.id===id)??null;},
  clock:async tx=>({now:new Date(h.now),backendPid:tx.backendPid,transactionId:tx.stamp}),
  account:async()=>({id:'actor',tenantId:'tenant',authVersion:h.revoked?1:0,status:'active',role:'researcher',isTenantAdmin:false,tenant:{status:'active'}}),
  cancellation:async(tx,r)=>tx.state.operations.find(o=>o.id===r.cancellation_id)??null,
  replace:async(tx,previous,next,claim)=>{const at=tx.state.jobs.findIndex(r=>r.id===previous.id),live=tx.state.jobs[at];if(at<0||live.lease_generation!==previous.lease_generation||live.status!==previous.status||live.lease_token!==previous.lease_token||live.lease_owner!==previous.lease_owner||(!claim&&(!live.lease_token||+new Date(live.lease_expires_at)<=h.now)))return null;tx.state.jobs[at]=clone(next);return clone(next);},
  audit:async(tx,a)=>{if(tx.state.audits.some(x=>x.id===a.id))throw Error('duplicate audit');tx.state.audits.push(clone(a));},
  auditById:async(tx,id)=>tx.state.audits.find(a=>a.id===id)??null,
  nativeRun:async(tx,id)=>tx.state.runs[id]??null,
  reservations:async(tx,_s,user,op)=>tx.state.jobs.filter(r=>r.checkpoint.targets.some(t=>t.methodKey===op.methodKey)||r.actor_id===user.accountId&&r.study_id===op.studyId&&['queued','running','recovering','cancelling'].includes(r.status)&&(r.snapshot_id===op.snapshotId||r.checkpoint.targets.some(t=>t.snapshotId===op.snapshotId))),
 };
 h.repo=repo;h.issuer=createDescriptiveJobCapabilityIssuer();
 const nativeAudit=(tx,ctx,run,action,meta={})=>{const a={id:'native-audit-'+(++h.sequence),...scope,accountId:ctx.actor.accountId,action,target:run.runId,meta};tx.state.audits.push(a);return a;};
 h.proof=(tx,ctx,status)=>({checkpoint:clone(tx.state.jobs.find(r=>r.id===ctx.job.id).checkpoint),terminal:{status,openClaimIds:[],targets:ctx.job.checkpoint.targets.map(t=>{const run=t.runId?tx.state.runs[t.runId]:null,state=!run?'not_started':run.status==='cancelled'?'cancelled':run.status==='failed'?'failed':'published',a=run?[...tx.state.audits].reverse().find(a=>a.target===run.runId&&['research_method_run_publish','research_method_run_cancel','research_method_run_failed'].includes(a.action)):null;return{targetId:t.targetId,runId:t.runId,inputHash:t.inputHash,state,proofId:a?.id??ctx.stopProofId};})}});
 h.advance=async ctx=>{
  h.contexts.push(ctx);if(h.customAdvance)return h.customAdvance(ctx);
  const target=ctx.job.checkpoint.targets.find(t=>!t.runId||!['needs_review','completed','needs_input'].includes(h.state.runs[t.runId]?.status));if(!target)return;
  let context=ctx.nativeContext(target.targetId),run;
  await h.transaction(async tx=>{
   const op={kind:'prepare',scope,studyId:'study',snapshotId:target.snapshotId,methodKey:target.methodKey,context};await h.adapter.beforeLocks(tx,ctx.actor,op);
   const row=tx.state.jobs.find(r=>r.id===ctx.job.id);if(row.branch==='full'&&row.checkpoint.runGroupId===null)await ctx.checkpointInTransaction(tx,{...clone(row.checkpoint),runGroupId:'native-full-group'});
   run=target.runId?tx.state.runs[target.runId]:{runId:'run-'+(++h.sequence),scope:clone(scope),studyId:'study',snapshotId:target.snapshotId,methodKey:target.methodKey,inputHash:hash({target:target.targetId}),accountId:'actor',sessionId:'session',agentId:'agent',skillVersion:1,executorVersion:'descriptive-v1',status:'queued',updatedAt:new Date(h.now).toISOString(),claim:null,marker:{version:1,jobId:ctx.job.id,targetId:target.targetId,bindingHash:hash({jobId:ctx.job.id,targetId:target.targetId,scope,studyId:'study',snapshotId:target.snapshotId,methodKey:target.methodKey,operator})}};
   tx.state.runs[run.runId]=clone(run);if(!tx.state.sessions.length)tx.state.sessions.push('session');await h.adapter.bind(tx,ctx.actor,op,run);if(h.failPrepare)throw Error('prepare rolled back');
  });
  context={...context,target:{...context.target,runId:run.runId,inputHash:run.inputHash}};
  await h.transaction(async tx=>{run=tx.state.runs[run.runId];const op={kind:'dispatch',scope,studyId:'study',snapshotId:target.snapshotId,methodKey:target.methodKey,context};await h.adapter.beforeLocks(tx,ctx.actor,op);await h.adapter.verify(tx,ctx.actor,op,run);await h.adapter.beforeDispatch(tx,ctx.actor,op,run);run.status='running';run.claim='claim-'+(++h.sequence);tx.state.nativeWrites++;if(h.failDispatch)throw Error('dispatch rolled back');});
  if(h.worker)await h.worker(ctx);
  await h.transaction(async tx=>{run=tx.state.runs[run.runId];const op={kind:'publish',scope,studyId:'study',snapshotId:target.snapshotId,methodKey:target.methodKey,context};await h.adapter.beforeLocks(tx,ctx.actor,op);if(h.publishDenied)throw Object.assign(Error('private permission detail'),{code:'METHOD_AUTHORIZATION_REVOKED',status:403});await h.adapter.verify(tx,ctx.actor,op,run);run.status='needs_review';nativeAudit(tx,ctx,run,'research_method_run_publish',{claim:run.claim});tx.state.nativeWrites++;await h.adapter.outcome(tx,ctx.actor,op,run,'published');});
 };
 const branch={
  advance:ctx=>h.advance(ctx),
  reconcile:async(tx,ctx)=>{if(h.customReconcile)return h.customReconcile(tx,ctx);const targets=tx.state.jobs.find(r=>r.id===ctx.job.id).checkpoint.targets;if(targets.every(t=>t.runId&&['needs_review','completed','needs_input'].includes(tx.state.runs[t.runId]?.status)))return h.proof(tx,{...ctx,job:{...ctx.job,checkpoint:{...ctx.job.checkpoint,targets}}},ctx.settlement?.kind==='cancel'?'cancelled':'completed');return{checkpoint:clone(tx.state.jobs.find(r=>r.id===ctx.job.id).checkpoint),terminal:null};},
  settle:async(tx,ctx,purpose)=>{h.settlements??=[];h.settlements.push(purpose);for(const t of ctx.job.checkpoint.targets){if(!t.runId)continue;const run=tx.state.runs[t.runId];if(!['queued','running'].includes(run.status))continue;const context=ctx.nativeContext(t.targetId),op={kind:'settle',scope,studyId:'study',snapshotId:t.snapshotId,methodKey:t.methodKey,context,settlement:purpose};await h.adapter.beforeLocks(tx,ctx.actor,op);await h.adapter.verify(tx,ctx.actor,op,run);run.status=purpose.kind==='cancel'?'cancelled':'failed';nativeAudit(tx,ctx,run,purpose.kind==='cancel'?'research_method_run_cancel':'research_method_run_failed',{jobId:ctx.job.id,runtimeFailure:purpose.kind!=='cancel',errorCode:purpose.kind==='cancel'?'CANCELLED':purpose.code});tx.state.nativeWrites++;await h.adapter.outcome(tx,ctx.actor,op,run,purpose.kind==='cancel'?'cancelled':'failed');}return h.proof(tx,ctx,purpose.kind==='cancel'?'cancelled':'failed');},
 };
 h.options={prisma:{},withAuthorizationMutation:async(_p,tenant,fn,options)=>{assert.equal(tenant,'tenant');assert.deepEqual(options,{studyGroupId:'group',researchProjectId:'project',includeOfficial:true});return h.transaction(fn);},issuer:h.issuer,canonicalHash:hash,deployment:{deploymentId:'deployment',allowedTenantIds:['tenant']},repository:repo,createBranches:({adapter})=>{h.adapter=adapter;return{ordinary:branch,full:branch};},timers:{setInterval:(fn,ms)=>{const id=++h.sequence;h.timers.set(id,{fn,ms});return id;},clearInterval:id=>h.timers.delete(id)}};
 h.create=()=>h.api=createExecutionJobConsumer(h.options);h.cancel=()=>h.transaction(async tx=>{const r=tx.state.jobs[0],operation={id:'cancel-operation',tenant_id:'tenant',actor_id:'actor',request_key:'cancel-original-key',request_hash:'c'.repeat(64),action:'analysis.job.cancel',target_id:r.id,audit_id:'cancel-audit',result:{studyId:'study',jobId:r.id,status:'cancelling',receipt:{action:'analysis.job.cancel',requestKey:'cancel-original-key',requestHash:'c'.repeat(64),authVersion:0,targetId:r.id}},cancellation_audit:{id:'cancel-audit',...scope,accountId:'actor',action:'researchhub.analysis.job.cancel',target:r.id,meta:{studyId:'study',requestKey:'cancel-original-key',requestHash:'c'.repeat(64),authVersion:0}}};tx.state.operations.push(operation);tx.state.audits.push(operation.cancellation_audit);Object.assign(r,{status:'cancelling',lease_generation:r.lease_generation+1,lease_token:null,lease_owner:null,lease_expires_at:null,heartbeat_at:null,cancellation_id:operation.id});});
 return h;
}

test('import and invalid configuration do no I/O; both branch bridges are mandatory',()=>{const h=fixture();for(const change of [{deployment:{deploymentId:'',allowedTenantIds:['tenant']}},{deployment:{deploymentId:'deployment',allowedTenantIds:[]}},{issuer:{}},{canonicalHash:null},{createBranches:()=>({ordinary:{}})}])assert.throws(()=>createExecutionJobConsumer({...h.options,...change}));assert.equal(h.discovered.length,0);assert.equal(h.state.audits.length,0);});
test('ordinary authVersion0 completes with exact native proof, private capability and zero old-job changes',async()=>{const h=fixture(),old=clone(h.state.oldJobs),api=h.create();const result=await api.tick();assert.equal(result.status,'completed');assert.equal(h.state.jobs[0].compute_attempt,1);assert.equal(h.state.runs[Object.keys(h.state.runs)[0]].status,'needs_review');assert.deepEqual(h.state.oldJobs,old);assert.deepEqual(Object.keys(api).sort(),['adapter','availability','start','stop','tick']);assert(!JSON.stringify(api).includes('owner'));assert.equal(h.adapter.capabilities.issue,undefined);assert(!JSON.stringify(h.contexts).includes('lease_token'));});
test('full targets in one generation charge once across normal batches',async()=>{const h=fixture([job('job','full')]);await h.create().tick();assert.equal(h.state.jobs[0].status,'completed');assert.equal(h.state.jobs[0].lease_generation,1);assert.equal(h.state.jobs[0].compute_attempt,1);assert.equal(h.state.audits.filter(a=>a.action==='researchhub.analysis.job.dispatch').length,1);assert.equal(Object.keys(h.state.runs).length,2);});
test('only new-table candidates of fixed deployment and allowed tenants are considered; active lease is not stolen',async()=>{const other={...job('other'),deployment_id:'other'},live={...job(),status:'running',lease_generation:1,lease_token:'old-secret',lease_owner:'other',heartbeat_at:new Date(1).toISOString(),lease_expires_at:new Date(Date.parse('2026-11-18T02:00:00Z')+120000).toISOString()};const h=fixture([live,other]);const result=await h.create().tick();assert.equal(result.status,'idle');assert.equal(h.state.jobs[0].lease_generation,1);assert.deepEqual(h.discovered,[{tenant:'tenant',deployment:'deployment',limit:20}]);});
test('dispatch audit and attempt counter rollback together; prepare binding and Session also rollback',async()=>{for(const stage of ['failPrepare','failDispatch']){const h=fixture();h[stage]=true;await h.create().tick();assert.equal(h.state.jobs[0].compute_attempt,0);assert.equal(h.state.audits.filter(a=>a.action==='researchhub.analysis.job.dispatch').length,0);if(stage==='failPrepare'){assert.equal(Object.keys(h.state.runs).length,0);assert.equal(h.state.sessions.length,0);assert.equal(h.state.jobs[0].checkpoint.targets[0].runId,null);}}});
test('expired DB-clock lease is taken over in a new generation without charging prepare',async()=>{const r={...job(),status:'recovering',lease_generation:7,compute_attempt:2,lease_owner:'old',lease_token:'old',heartbeat_at:new Date(1).toISOString(),lease_expires_at:new Date(2).toISOString()},h=fixture([r]);await h.create().tick();assert.equal(h.state.jobs[0].lease_generation,8);assert.equal(h.state.jobs[0].compute_attempt,3);assert.equal(h.state.jobs[0].status,'completed');});
test('cancellation fences a late Worker publication and permits settlement even after third charge',async()=>{const r={...job(),compute_attempt:2},h=fixture([r]),entered=deferred(),release=deferred();h.worker=async()=>{entered.resolve();await release.promise;};const api=h.create(),running=api.tick();await entered.promise;assert.equal(h.state.jobs[0].compute_attempt,3);await h.cancel();const atCancel=clone(h.state);release.resolve();assert.equal((await running).status,'lease-lost');assert.deepEqual(h.state,atCancel);h.worker=null;assert.equal((await api.tick()).status,'cancelled');assert.equal(h.state.jobs[0].compute_attempt,3);assert.equal(h.settlements[0].kind,'cancel');assert(Object.values(h.state.runs).every(r=>r.status==='cancelled'));});
test('exhausted new generation reconciles published facts first and never computes a fourth time',async()=>{const h=fixture([{...job(),compute_attempt:3}]);h.customAdvance=()=>{throw Error('FORBIDDEN_FOURTH_COMPUTE');};assert.equal((await h.create().tick()).status,'failed');assert.equal(h.state.jobs[0].compute_attempt,3);assert.equal(Object.keys(h.state.runs).length,0);assert.equal(h.state.sessions.length,0);assert.equal(h.settlements[0].kind,'runtime-failure');assert.equal(h.settlements[0].code,'ANALYSIS_JOB_ATTEMPTS_EXHAUSTED');});
test('copied, foreign and same-issuer unclaimed capabilities are not native authority',async()=>{const h=fixture(),entered=deferred(),release=deferred();h.customAdvance=async ctx=>{h.contexts.push(ctx);entered.resolve(ctx);await release.promise;throw Object.assign(Error('stop'),{code:'METHOD_AUTHORIZATION_REVOKED'});};const api=h.create(),running=api.tick(),ctx=await entered.promise,native=ctx.nativeContext('ordinary');const binding=h.issuer.read(native.capability);for(const cap of [{},{...native.capability},JSON.parse(JSON.stringify(native.capability)),h.issuer.issue(binding),createDescriptiveJobCapabilityIssuer().issue(binding)])await h.transaction(async tx=>{const op={kind:'prepare',scope,studyId:'study',snapshotId:'snapshot',methodKey:'original-method-key',context:{...native,capability:cap}};await assert.rejects(h.adapter.beforeLocks(tx,actor,op));});release.resolve();await running;});
test('checkpoint bridge cannot bind null targets or overwrite freshly bound targets from stale ctx',async()=>{const h=fixture();h.customAdvance=async ctx=>{await h.transaction(async tx=>{const native=ctx.nativeContext('ordinary'),op={kind:'prepare',scope,studyId:'study',snapshotId:'snapshot',methodKey:'original-method-key',context:native};await h.adapter.beforeLocks(tx,actor,op);const cp=clone(ctx.job.checkpoint);cp.targets[0].runId='invented';cp.targets[0].inputHash='a'.repeat(64);await assert.rejects(ctx.checkpointInTransaction(tx,cp));});throw Error('stop');};await h.create().tick();assert.equal(h.state.jobs[0].checkpoint.targets[0].runId,null);});
test('transaction proxy reuse cannot revive a Job-lock proof in verify or beforeDispatch',async()=>{const h=fixture();h.customAdvance=async ctx=>{await h.transaction(async tx=>{const native=ctx.nativeContext('ordinary'),op={kind:'prepare',scope,studyId:'study',snapshotId:'snapshot',methodKey:'original-method-key',context:native};await h.adapter.beforeLocks(tx,actor,op);tx.stamp='another-physical-transaction';await assert.rejects(h.adapter.verify(tx,actor,op,{}));await assert.rejects(h.adapter.beforeDispatch(tx,actor,op,{}));});throw Error('stop');};await h.create().tick();assert.equal(h.state.jobs[0].compute_attempt,0);});
test('permissions/source failure stops without retry or fabricated cancellation',async()=>{const h=fixture();let n=0;h.customAdvance=async()=>{n++;throw Object.assign(Error('private message'),{code:'ANALYSIS_BASIS_STALE'});};assert.equal((await h.create().tick()).status,'blocked');assert.equal(n,1);assert.equal(h.state.jobs[0].cancellation_id,null);assert.equal(Object.keys(h.state.runs).length,0);assert.equal((await h.api.tick()).status,'idle');assert.equal(h.state.jobs[0].error_code,'ANALYSIS_BASIS_STALE');});
test('wrong actor version is control-plane blocked and never receives native capability',async()=>{const h=fixture();h.revoked=true;assert.equal((await h.create().tick()).status,'blocked');assert.equal(h.contexts.length,0);assert.equal(h.state.jobs[0].lease_token,null);});
test('stop clears owned timers, refuses new work and leaves lease for recovery rather than cancelling',async()=>{const h=fixture(),entered=deferred(),release=deferred();h.worker=async()=>{entered.resolve();await release.promise;};const api=h.create(),running=api.tick();await entered.promise;assert([...h.timers.values()].some(t=>t.ms===20000));const stopped=api.stop();assert.equal(h.timers.size,0);release.resolve();await running;await stopped;assert.equal(h.state.jobs[0].cancellation_id,null);assert.equal((await api.tick()).status,'stopped');});
test('done boolean or mismatched native audit never makes Job completed',async()=>{for(const terminal of [{done:true},{status:'completed',openClaimIds:[],targets:[{targetId:'ordinary',runId:null,inputHash:null,state:'not_started',proofId:'fake'}]}]){const h=fixture();h.customReconcile=async(_tx,ctx)=>({checkpoint:ctx.job.checkpoint,terminal});assert.equal((await h.create().tick()).status,'blocked');assert.notEqual(h.state.jobs[0].status,'completed');}});
test('default discovery invokes only scoped metadata function and never a legacy queue',async()=>{const calls=[],prisma={withTenantTransaction:async(tenant,g,p,fn)=>{assert.equal(tenant,'tenant');assert.equal(g,undefined);assert.equal(p,undefined);return fn({$executeRaw:async(s,...v)=>calls.push([s.join('?'),v]),$queryRaw:async(s,...v)=>{calls.push([s.join('?'),v]);return[];}});}};await executionJobConsumerRepository.discover(prisma,'tenant','deployment',20);assert(calls.some(c=>c[0].includes('rh_analysis.discover_execution_jobs')));assert(!JSON.stringify(calls).includes('knowledge_chat'));});
test('DB heartbeat extends one lease without a new generation or compute charge; expiry makes late publication zero-write',async()=>{
 const h=fixture(),entered=deferred(),release=deferred();h.worker=async()=>{entered.resolve();await release.promise;};const api=h.create(),running=api.tick();await entered.promise;
 h.now+=20000;[...h.timers.values()].find(t=>t.ms===20000).fn();await h.transaction(async()=>{});assert.equal(h.state.jobs[0].lease_generation,1);assert.equal(h.state.jobs[0].compute_attempt,1);assert.equal(+new Date(h.state.jobs[0].lease_expires_at),h.now+120000);
 h.now+=120001;const expired=clone(h.state);release.resolve();assert.equal((await running).status,'lease-lost');assert.deepEqual(h.state,expired);
 h.worker=null;assert.equal((await api.tick()).status,'completed');assert.equal(h.state.jobs[0].lease_generation,2);assert.equal(h.state.jobs[0].compute_attempt,2);assert.equal(Object.keys(h.state.runs).length,1);assert.equal(h.state.sessions.length,1);
});
test('published facts at attempt three reconcile to completion without dispatch or a runtime-failure audit',async()=>{
 const h=fixture();await h.create().tick();const originalNativeWrites=h.state.nativeWrites,runCount=Object.keys(h.state.runs).length;Object.assign(h.state.jobs[0],{status:'recovering',compute_attempt:3});h.customAdvance=()=>{throw Error('FORBIDDEN_PREPARE_OR_DISPATCH');};
 assert.equal((await h.api.tick()).status,'completed');assert.equal(h.state.nativeWrites,originalNativeWrites);assert.equal(Object.keys(h.state.runs).length,runCount);assert.equal(h.state.audits.filter(a=>a.action==='researchhub.analysis.job.runtime-failure').length,0);
});
test('legacy reservation crosses auth versions and permanently reserved keys cannot be claimed by another actor',async()=>{
 const h=fixture();h.create();const op={kind:'prepare',scope,studyId:'study',snapshotId:'snapshot',methodKey:'different-new-key'};
 await h.transaction(async tx=>{await assert.rejects(h.adapter.beforeLocks(tx,{...actor,authVersion:1},op),e=>e.code==='ANALYSIS_JOB_RESERVED');await assert.rejects(h.adapter.beforeLocks(tx,{...actor,accountId:'other'}, {...op,methodKey:'original-method-key'}),e=>e.code==='ANALYSIS_JOB_RESERVED');});
 Object.assign(h.state.jobs[0],{status:'completed'});await h.transaction(async tx=>{await h.adapter.beforeLocks(tx,actor,op);await assert.rejects(h.adapter.beforeLocks(tx,actor,{...op,methodKey:'original-method-key'}));await assert.rejects(h.adapter.beforeLocks(tx,actor,{...op,methodKey:'analysis-job-native-unseen-reserved-key'}));});
});
test('two settle purposes cannot be exchanged even on the same genuine cancellation capability',async()=>{
 const h=fixture();await h.cancel();const factory=h.options.createBranches;h.options.createBranches=deps=>{const branches=factory(deps),original=branches.ordinary.settle;branches.ordinary.settle=async(tx,ctx,purpose)=>{assert.equal(purpose.kind,'cancel');const context=ctx.nativeContext('ordinary'),op={kind:'settle',scope,studyId:'study',snapshotId:'snapshot',methodKey:'original-method-key',context,settlement:{kind:'runtime-failure',code:'ANALYSIS_JOB_ATTEMPTS_EXHAUSTED'}};await assert.rejects(h.adapter.beforeLocks(tx,ctx.actor,op),e=>e.code==='DESCRIPTIVE_JOB_FENCE_LOST');return original(tx,ctx,purpose);};return branches;};
 assert.equal((await h.create().tick()).status,'cancelled');assert.equal(h.state.jobs[0].compute_attempt,0);assert.equal(Object.keys(h.state.runs).length,0);assert.equal(h.state.sessions.length,0);
});
test('stale checkpoint cannot erase a freshly bound Run, and ordinary checkpoint cannot accept a full claim',async()=>{
 const h=fixture();h.customAdvance=async ctx=>{h.customAdvance=null;await h.advance(ctx);const t=h.state.jobs[0].checkpoint.targets[0],context={...ctx.nativeContext('ordinary'),target:{...ctx.nativeContext('ordinary').target,runId:t.runId,inputHash:t.inputHash}};
  await h.transaction(async tx=>{const op={kind:'prepare',scope,studyId:'study',snapshotId:'snapshot',methodKey:t.methodKey,context};await h.adapter.beforeLocks(tx,ctx.actor,op);await assert.rejects(ctx.checkpointInTransaction(tx,ctx.job.checkpoint));const cp=clone(tx.state.jobs[0].checkpoint);await assert.rejects(ctx.checkpointInTransaction(tx,{...cp,runGroupId:'unexpected-full-group'}));await assert.rejects(ctx.checkpointInTransaction(tx,{...cp,finishedClaimIds:['invented-claim']}));});
 };
 assert.equal((await h.create().tick()).status,'completed');assert(h.state.jobs[0].checkpoint.targets[0].runId);
});
test('exact dispatch audit binding is checked rather than trusting its deterministic id',async()=>{
 const r={...job(),compute_attempt:1},h=fixture([r]);h.state.audits.push({id:'analysis-job-dispatch-'+hash({jobId:'job',generation:1}),...scope,accountId:'other',action:'researchhub.analysis.job.dispatch',target:'job',meta:{studyId:'study',authVersion:0,generation:1,computeAttempt:1}});
 assert.equal((await h.create().tick()).status,'lease-lost');assert.equal(h.state.jobs[0].compute_attempt,1);assert.equal(h.state.nativeWrites,0);assert.equal(h.state.audits.length,1);
});
test('a copied marker cannot bind another Run even with the current real compute capability',async()=>{
 const h=fixture();h.customAdvance=async ctx=>{await h.transaction(async tx=>{const context=ctx.nativeContext('ordinary'),op={kind:'prepare',scope,studyId:'study',snapshotId:'snapshot',methodKey:'original-method-key',context};await h.adapter.beforeLocks(tx,ctx.actor,op);const forged={runId:'forged-run',scope,studyId:'another-study',snapshotId:'snapshot',methodKey:'original-method-key',inputHash:'a'.repeat(64),accountId:'actor',sessionId:'session',agentId:'agent',skillVersion:1,executorVersion:'descriptive-v1',marker:{version:1,jobId:'job',targetId:'ordinary',bindingHash:hash({jobId:'job',targetId:'ordinary',scope,studyId:'study',snapshotId:'snapshot',methodKey:'original-method-key',operator})}};await assert.rejects(h.adapter.bind(tx,ctx.actor,op,forged));});throw Error('stop');};await h.create().tick();assert.equal(h.state.jobs[0].checkpoint.targets[0].runId,null);assert.equal(Object.keys(h.state.runs).length,0);
});
test('native audit id and actual metadata must match; published row alone is not a terminal proof',async()=>{
 const h=fixture();h.worker=async()=>{};const factory=h.options.createBranches;h.options.createBranches=deps=>{const branches=factory(deps),reconcile=branches.ordinary.reconcile;branches.ordinary.reconcile=async(tx,ctx)=>{const proof=await reconcile(tx,ctx);if(proof.terminal)proof.terminal.targets[0].proofId='unrelated-existing-audit';return proof;};return branches;};h.state.audits.push({id:'unrelated-existing-audit',...scope,accountId:'actor',action:'research_method_run_publish',target:'different-run',meta:{claim:'different'}});
 assert.equal((await h.create().tick()).status,'blocked');assert.equal(Object.values(h.state.runs)[0].status,'needs_review');assert.notEqual(h.state.jobs[0].status,'completed');
});
test('one local tick is exclusive and read callbacks never re-lock a Job after Native Run locks',async()=>{
 const h=fixture(),entered=deferred(),release=deferred();h.worker=async()=>{entered.resolve();await release.promise;};const api=h.create(),running=api.tick();await entered.promise;assert.equal((await api.tick()).status,'busy');release.resolve();await running;assert.equal(h.state.jobs[0].compute_attempt,1);
});
test('full cancellation before the first prepare settles without creating group, Run or Session',async()=>{const h=fixture([job('job','full')]);await h.cancel();assert.equal((await h.create().tick()).status,'cancelled');assert.equal(h.state.jobs[0].checkpoint.runGroupId,null);assert.equal(Object.keys(h.state.runs).length,0);assert.equal(h.state.sessions.length,0);});
test('runtime exhaustion preserves published full targets, fails only unpublished bound Runs and records its actual cause',async()=>{
 const h=fixture([{...job('job','full'),compute_attempt:2}]),entered=deferred(),release=deferred();let calls=0;h.worker=async()=>{if(++calls===2){entered.resolve();await release.promise;}};const api=h.create(),running=api.tick();await entered.promise;h.now+=120001;release.resolve();assert.equal((await running).status,'lease-lost');const first=h.state.jobs[0].checkpoint.targets[0].runId;assert.equal(h.state.runs[first].status,'needs_review');h.worker=null;
 assert.equal((await api.tick()).status,'failed');assert.equal(h.state.jobs[0].compute_attempt,3);assert.equal(h.state.jobs[0].error_code,'ANALYSIS_JOB_ATTEMPTS_EXHAUSTED');assert.equal(h.state.runs[first].status,'needs_review');assert.equal(Object.values(h.state.runs).filter(r=>r.status==='failed').length,1);assert.equal(Object.keys(h.state.runs).length,2);
});
test('explicit start checks availability then starts background work without waiting for a Worker result',async()=>{
 const h=fixture(),entered=deferred(),release=deferred();h.worker=async()=>{entered.resolve();await release.promise;};const api=h.create();let started=false;const starting=api.start().then(()=>{started=true;});
 try{await entered.promise;await Promise.resolve();assert.equal(started,true);}finally{release.resolve();await starting;await api.stop();}
});
test('reentrant beforeLocks in one physical transaction reuses its Job lock even after Native rows are locked',async()=>{
 const h=fixture();let reentered=false;h.customAdvance=async ctx=>{await h.transaction(async tx=>{const context=ctx.nativeContext('ordinary'),op={kind:'prepare',scope,studyId:'study',snapshotId:'snapshot',methodKey:'original-method-key',context};await h.adapter.beforeLocks(tx,actor,op);const original=h.repo.lock;h.repo.lock=async()=>{throw Error('LATE_JOB_LOCK_AFTER_NATIVE');};try{await h.adapter.beforeLocks(tx,actor,op);reentered=true;}finally{h.repo.lock=original;}});throw Object.assign(Error('intentional fixture end'),{code:'ANALYSIS_JOB_BRIDGE_UNAVAILABLE'});};
 assert.equal((await h.create().tick()).status,'blocked');assert.equal(reentered,true);
});
test('missing candidate function at explicit start is unavailable, not an idle consumer',async()=>{const h=fixture();h.repo.discover=async()=>{throw Error('PRIVATE_DATABASE_DETAIL');};const api=h.create();await assert.rejects(api.start(),e=>e.code==='ANALYSIS_JOB_CONSUMER_UNAVAILABLE'&&!e.message.includes('PRIVATE'));assert.equal(h.timers.size,0);assert.equal(h.contexts.length,0);});
test('403 after dispatch writes only Job blocked metadata and never fabricates a Native basis failure',async()=>{
 const h=fixture();let before;h.worker=async()=>{before=clone(h.state);h.publishDenied=true;};assert.equal((await h.create().tick()).status,'blocked');assert.equal(Object.values(h.state.runs)[0].status,'running');assert.equal(h.state.nativeWrites,before.nativeWrites);assert.deepEqual(h.state.audits,before.audits);assert.equal(h.state.jobs[0].error_code,'METHOD_AUTHORIZATION_REVOKED');
});
test('publication committed but advance response lost reconciles the original native proof without another Worker',async()=>{
 const h=fixture();let workers=0;h.worker=async()=>workers++;h.customAdvance=async ctx=>{h.customAdvance=null;await h.advance(ctx);throw Object.assign(Error('commit response lost'),{code:'P2028'});};assert.equal((await h.create().tick()).status,'completed');assert.equal(workers,1);assert.equal(h.state.jobs[0].compute_attempt,1);assert.equal(Object.keys(h.state.runs).length,1);
});
test('unknown commit plus unavailable reconciliation retains recovering bindings; later reads finish without redispatch',async()=>{
 const h=fixture();let workers=0,unknownRead=false;h.worker=async()=>workers++;const factory=h.options.createBranches;h.options.createBranches=deps=>{const branches=factory(deps),read=branches.ordinary.reconcile;branches.ordinary.reconcile=async(tx,ctx)=>{if(unknownRead)throw Object.assign(Error('private DB response lost'),{code:'P2028'});return read(tx,ctx);};return branches;};
 h.customAdvance=async ctx=>{h.customAdvance=null;await h.advance(ctx);unknownRead=true;throw Object.assign(Error('commit response lost'),{code:'P2028'});};const api=h.create();assert.equal((await api.tick()).status,'recovering');assert.equal(h.state.jobs[0].status,'recovering');assert.equal(h.state.jobs[0].terminal_at,null);assert.equal(h.state.jobs[0].cancellation_id,null);assert.equal(Object.values(h.state.runs)[0].status,'needs_review');const binding=clone(h.state.jobs[0].checkpoint);
 unknownRead=false;assert.equal((await api.tick()).status,'completed');assert.equal(workers,1);assert.equal(h.state.jobs[0].compute_attempt,1);assert.deepEqual(h.state.jobs[0].checkpoint,binding);
});
test('concurrent starts and stop during discovery cannot leak an untracked polling timer',async()=>{
 const h=fixture([]),entered=deferred(),release=deferred(),discover=h.repo.discover;let first=true;h.repo.discover=async(...args)=>{if(first){first=false;entered.resolve();await release.promise;}return discover(...args);};const api=h.create(),a=api.start(),b=api.start();await entered.promise;const stopped=api.stop();release.resolve();await Promise.all([a,b,stopped]);assert.equal(h.timers.size,0);assert.equal((await api.tick()).status,'stopped');
});
test('without an execution Job, legacy queued Runs and all35 unbound logical targets are never adopted',async()=>{const h=fixture([]);h.state.runs.legacy={runId:'legacy',status:'queued',marker:null};h.state.legacyFullTargets=Array.from({length:35},(_,n)=>({targetId:'legacy-'+n,status:'queued',runId:null}));const before=clone(h.state);assert.equal((await h.create().tick()).status,'idle');assert.deepEqual(h.state,before);});
test('stop waits for an already-running owned heartbeat transaction and clears every timer',async()=>{
 const h=fixture(),workerEntered=deferred(),workerRelease=deferred(),pulseEntered=deferred(),pulseRelease=deferred();h.worker=async()=>{workerEntered.resolve();await workerRelease.promise;};const api=h.create(),running=api.tick();await workerEntered.promise;const replace=h.repo.replace;
 h.repo.replace=async(tx,r,n,claim)=>{if(n.heartbeat_at&&+new Date(n.heartbeat_at)>+new Date(r.heartbeat_at)){pulseEntered.resolve();await pulseRelease.promise;}return replace(tx,r,n,claim);};h.now+=20000;[...h.timers.values()].find(t=>t.ms===20000).fn();await pulseEntered.promise;let stopped=false;const stopping=api.stop().then(()=>{stopped=true;});workerRelease.resolve();await Promise.resolve();assert.equal(stopped,false);pulseRelease.resolve();await running;await stopping;assert.equal(h.timers.size,0);assert.equal(h.state.jobs[0].cancellation_id,null);
});
test('fresh module import with no environment performs no application I/O',async()=>{const{spawnSync}=await import('node:child_process'),url=new URL('./execution-job-consumer.mjs',import.meta.url).href,result=spawnSync(process.execPath,['--input-type=module','-e',`globalThis.fetch=()=>{throw Error('FORBIDDEN_HTTP')};await import(${JSON.stringify(url)});`],{encoding:'utf8',env:{}});assert.equal(result.status,0,result.stderr);assert.equal(result.stdout,'');});
test('reserved new-Job namespace rejects cross-scope legacy creation before any query or Native side effect',async()=>{
 const h=fixture([]);h.create();let queries=0;for(const method of ['reservations','read','lock','clock'])h.repo[method]=async()=>{queries++;return[];};const before=clone(h.state);
 await h.transaction(async tx=>{for(const methodKey of ['analysis-job-native-root-key','analysis-job-native-slice-'+hash({outside:'this-scope'})])await assert.rejects(h.adapter.beforeLocks(tx,actor,{kind:'create',scope,studyId:'another-study',snapshotId:'another-snapshot',methodKey}),e=>e.code==='ANALYSIS_JOB_RESERVED');});
 assert.equal(queries,0);assert.deepEqual(h.state,before);assert.equal(h.state.sessions.length,0);assert.equal(Object.keys(h.state.runs).length,0);assert.equal(h.state.audits.length,0);
});
test('trusted exact already-published Native namespace read retains compatibility but confers no dispatch authority',async()=>{
 const h=fixture([]);h.create();let queries=0;h.repo.reservations=async()=>{queries++;return[];};const methodKey='analysis-job-native-slice-'+hash({original:true}),run={runId:'original-run',scope,studyId:'study',snapshotId:'snapshot',methodKey,inputHash:'a'.repeat(64),accountId:'actor',sessionId:'session',agentId:'agent',skillVersion:1,executorVersion:'descriptive-v1',status:'needs_review',marker:{version:1,jobId:'original-job',targetId:'slice',bindingHash:'b'.repeat(64)}};
 await h.transaction(async tx=>{const op={kind:'create',scope,studyId:'study',snapshotId:'snapshot',methodKey,existing:run};await h.adapter.beforeLocks(tx,actor,op);await assert.rejects(h.adapter.beforeDispatch(tx,actor,{...op,kind:'dispatch'},run),e=>e.code==='DESCRIPTIVE_JOB_FENCE_LOST');await assert.rejects(h.adapter.beforeLocks(tx,actor,{...op,snapshotId:'other-snapshot'}),e=>e.code==='ANALYSIS_JOB_RESERVED');});assert.equal(queries,0);assert.equal(h.state.nativeWrites,0);
});
test('ordinary original published needs_input reconciles without changing its Run, claim or publish audit',async()=>{
 const h=fixture();let originalRun,originalAudit,workers=0;h.worker=async()=>workers++;h.customAdvance=async ctx=>{h.customAdvance=null;await h.advance(ctx);const run=Object.values(h.state.runs)[0];run.status='needs_input';run.originalValueMarker='PRIVATE-ORIGINAL-VALUE';originalRun=clone(run);originalAudit=clone(h.state.audits.find(a=>a.action==='research_method_run_publish'));throw Object.assign(Error('publication response lost'),{code:'P2028'});};
 assert.equal((await h.create().tick()).status,'completed');assert.equal(workers,1);assert.deepEqual(Object.values(h.state.runs)[0],originalRun);assert.deepEqual(h.state.audits.find(a=>a.id===originalAudit.id),originalAudit);assert.equal(h.state.jobs[0].compute_attempt,1);
});
test('full cancel preserves published needs_input and stops an unstarted target without another Run',async()=>{
 const h=fixture([job('job','full')]);let original;h.customAdvance=async ctx=>{h.customAdvance=null;await h.advance(ctx);const run=Object.values(h.state.runs)[0];run.status='needs_input';original=clone(run);throw Object.assign(Error('readback unknown'),{code:'P2028'});};const api=h.create();assert.equal((await api.tick()).status,'recovering');await h.cancel();assert.equal((await api.tick()).status,'cancelled');assert.deepEqual(h.state.runs[original.runId],original);assert.equal(Object.keys(h.state.runs).length,1);assert.equal(h.state.jobs[0].checkpoint.targets[1].runId,null);
});
test('runtime settlement preserves published needs_input while unstarted targets get no fabricated Native result',async()=>{
 const h=fixture([{...job('job','full'),compute_attempt:2}]);let original;h.customAdvance=async ctx=>{h.customAdvance=null;await h.advance(ctx);const run=Object.values(h.state.runs)[0];run.status='needs_input';original=clone(run);throw Object.assign(Error('readback unknown'),{code:'P2028'});};const api=h.create();assert.equal((await api.tick()).status,'recovering');assert.equal((await api.tick()).status,'failed');assert.deepEqual(h.state.runs[original.runId],original);assert.equal(Object.keys(h.state.runs).length,1);assert.equal(h.state.jobs[0].checkpoint.targets[1].runId,null);assert.equal(h.state.jobs[0].error_code,'ANALYSIS_JOB_ATTEMPTS_EXHAUSTED');
});
test('legacy exact needs_input success read preserves its existing reservation compatibility',async()=>{
 const h=fixture();await h.create().tick();const run=Object.values(h.state.runs)[0];run.status='needs_input';const before=clone(h.state);await h.transaction(tx=>h.adapter.beforeLocks(tx,actor,{kind:'create',scope,studyId:'study',snapshotId:'snapshot',methodKey:run.methodKey,existing:run}));assert.deepEqual(h.state,before);
});
test('start during an in-flight stop rejects; concurrent stops share completion and leave zero timers or later claims',async()=>{
 const h=fixture(),entered=deferred(),release=deferred();h.worker=async()=>{entered.resolve();await release.promise;};const api=h.create();await api.start();await entered.promise;const oldPoll=[...h.timers.values()].find(t=>t.ms!==20000),a=api.stop(),b=api.stop();
 try{await assert.rejects(api.start(),e=>e.code==='ANALYSIS_JOB_CONSUMER_STOPPING');assert.equal(a,b);}finally{release.resolve();await Promise.all([a,b]);await api.stop();}
 assert.equal(h.timers.size,0);const discovered=h.discovered.length;h.state.jobs.push(job('later-job'));oldPoll?.fn();await Promise.resolve();assert.equal((await api.tick()).status,'stopped');assert.equal(h.discovered.length,discovered);assert.equal(h.timers.size,0);
});
test('idle polling is1second while an active claim heartbeats20seconds and leases120seconds',async()=>{
 const h=fixture([]),entered=deferred(),release=deferred();h.worker=async()=>{entered.resolve();await release.promise;};const api=h.create();await api.start();await h.transaction(async()=>{});assert.deepEqual([...h.timers.values()].map(t=>t.ms),[1000]);h.state.jobs.push(job());[...h.timers.values()].find(t=>t.ms===1000).fn();await entered.promise;assert.deepEqual([...h.timers.values()].map(t=>t.ms).sort((a,b)=>a-b),[1000,20000]);assert.equal(+new Date(h.state.jobs[0].lease_expires_at)-h.now,120000);release.resolve();await api.stop();assert.equal(h.timers.size,0);
});
test('approved finite full-source409 codes block only the Job and never write Native scientific failure',async()=>{
 const codes=['ANALYSIS_BASIS_STALE','FULL_STUDY_CASE_CHANGED','FULL_STUDY_PROTOCOL_CHANGED','FULL_STUDY_POLICY_CHANGED','FULL_STUDY_SUBJECT_CHANGED','FULL_STUDY_FORM_CHANGED','FULL_STUDY_ENROLLMENT_CHANGED','FULL_STUDY_VISIT_CHANGED','FULL_STUDY_ASSIGNMENT_DUPLICATE','FULL_STUDY_SOURCE_NOT_LOCKED','FULL_STUDY_SOURCE_CHANGED','FULL_STUDY_SCORE_ALGORITHM_CHANGED','FULL_STUDY_PLAN_CHANGED','FULL_STUDY_PLAN_NOT_APPROVED','FULL_STUDY_SLICE_CHANGED','PARTICIPATION_CAPTURE_BLOCKED','PROTOCOL_BINDING_CHANGED','FORM_REVISION_INTEGRITY_INVALID','FORM_LEGACY_UNVERSIONED','FULL_STUDY_NUMERIC_RANGE','FULL_STUDY_OBSERVATION_INVALID','FULL_STUDY_VISIT_MAP_INVALID','FULL_STUDY_VARIABLES_INVALID'];
 for(const code of codes){const h=fixture([job('job','full')]);h.customAdvance=async()=>{throw Object.assign(Error('private source detail'),{status:409,code});};assert.equal((await h.create().tick()).status,'blocked',code);assert.equal(h.state.jobs[0].error_code,code);assert.equal(h.state.nativeWrites,0);assert.equal(Object.keys(h.state.runs).length,0);assert.equal(h.state.audits.length,0);assert.equal(h.state.jobs[0].compute_attempt,0);}
 const h=fixture([job('job','full')]);h.customAdvance=async()=>{throw Object.assign(Error('native source conflict'),{getStatus:()=>409,getResponse:()=>({code:'FULL_STUDY_SOURCE_CHANGED'})});};assert.equal((await h.create().tick()).status,'blocked');
});
test('only the three explicit QualityGateError codes block the Job without Native writes',async()=>{
 for(const code of ['QUALITY_GATE_REQUIRED','QUALITY_GATE_STALE','QUALITY_GATE_BLOCKED']){const h=fixture([job('job','full')]);h.customAdvance=async()=>{throw Object.assign(Error('private quality detail'),{name:'QualityGateError',code});};assert.equal((await h.create().tick()).status,'blocked',code);assert.equal(h.state.jobs[0].error_code,code);assert.equal(h.state.nativeWrites,0);assert.equal(h.state.audits.length,0);}
});
test('only six source-verified configuration503 codes are blocked rather than retried as unknown',async()=>{
 for(const code of ['FULL_STUDY_BATCH_NATIVE_UNAVAILABLE','FULL_STUDY_BATCH_UNAVAILABLE','FULL_STUDY_PREPARE_UNAVAILABLE','FULL_STUDY_PUBLICATION_AUTHORITY_UNAVAILABLE','FULL_STUDY_PROCESS_AUTHORITY_UNAVAILABLE','FULL_STUDY_CANCEL_AUTHORITY_UNAVAILABLE']){const h=fixture([job('job','full')]);h.customAdvance=async()=>{throw Object.assign(Error('private config detail'),{status:503,code});};assert.equal((await h.create().tick()).status,'blocked',code);assert.equal(h.state.jobs[0].error_code,code);assert.equal(h.state.nativeWrites,0);assert.equal(h.state.audits.length,0);}
});
test('unlisted full codes, ordinary409, wrong source status and non-quality errors remain unknown with original bindings',async()=>{
 const errors=[{status:409,code:'FULL_STUDY_UNLISTED_CONFLICT'},{status:503,code:'FULL_STUDY_UNLISTED_UNAVAILABLE'},{status:503,code:'FULL_STUDY_CAPABILITIES_CONTEXT_CHANGED'},{status:409,code:'ORDINARY_UNKNOWN_CONFLICT'},{status:500,code:'FULL_STUDY_SOURCE_CHANGED'},{status:409,code:'QUALITY_GATE_STALE'},{name:'QualityGateError',code:'QUALITY_GATE_UNLISTED'},{code:'P2028'},{name:'TypeError'}];
 for(const fields of errors){const h=fixture([job('job','full')]),before=clone(h.state.jobs[0].checkpoint);h.customAdvance=async()=>{throw Object.assign(Error('private unknown detail'),fields);};assert.equal((await h.create().tick()).status,'recovering',JSON.stringify(fields));assert.deepEqual(h.state.jobs[0].checkpoint,before);assert.equal(h.state.jobs[0].terminal_at,null);assert.equal(h.state.nativeWrites,0);assert.equal(h.state.audits.length,0);assert.equal(h.state.jobs[0].compute_attempt,0);}
});

function assertAvailability(h,api,state){
 const observed=()=>({state:clone(h.state),sequence:h.sequence,stamps:h.stamps,discovered:clone(h.discovered),timers:[...h.timers].map(([id,v])=>({id,ms:v.ms}))}),before=observed();
 for(let n=0;n<20;n++){const value=api.availability();assert.deepEqual(value,{available:state==='ready',state});assert.equal(value?.then,undefined);assert.deepEqual(Object.keys(value).sort(),['available','state']);}
 assert.deepEqual(observed(),before,'health getter performed work or changed lifecycle');
}
test('availability is synchronous metadata only through unstarted, starting, ready, stopping and stopped',async()=>{
 const h=fixture([]),entered=deferred(),release=deferred(),discover=h.repo.discover;let first=true;h.repo.discover=async(...args)=>{if(first){first=false;entered.resolve();await release.promise;}return discover(...args);};const api=h.create();assertAvailability(h,api,'unstarted');assert.equal(h.discovered.length,0);const starting=api.start();await entered.promise;
 try{assertAvailability(h,api,'starting');}finally{release.resolve();await starting;}
 await h.transaction(async()=>{});assertAvailability(h,api,'ready');const stopping=api.stop();assertAvailability(h,api,'stopping');await stopping;assertAvailability(h,api,'stopped');assert.equal(h.timers.size,0);
});
test('availability stays ready while busy and reports stopping until the owned Worker settles',async()=>{
 const h=fixture(),entered=deferred(),release=deferred();h.worker=async()=>{entered.resolve();await release.promise;};const api=h.create();await api.start();await entered.promise;
 try{assertAvailability(h,api,'ready');const stop=api.stop();assertAvailability(h,api,'stopping');assert.equal(api.stop(),stop);release.resolve();await stop;assertAvailability(h,api,'stopped');assert.equal(h.timers.size,0);}finally{release.resolve();await api.stop();}
});
test('availability reports an unavailable background without clearing its error or exposing it',async()=>{
 const h=fixture([]),api=h.create();await api.start();await h.transaction(async()=>{});assertAvailability(h,api,'ready');h.repo.discover=async()=>{throw Error('PRIVATE_DATABASE_SECRET');};[...h.timers.values()].find(v=>v.ms===1000).fn();await new Promise(setImmediate);
 assertAvailability(h,api,'unavailable');assert.equal(h.timers.size,0);await assert.rejects(api.tick(),e=>e.code==='ANALYSIS_JOB_CONSUMER_UNAVAILABLE');assertAvailability(h,api,'unavailable');await api.stop();assertAvailability(h,api,'stopped');
});
test('availability during stop-discovery never starts a polling timer or loses the stopping state',async()=>{
 const h=fixture([]),entered=deferred(),release=deferred(),discover=h.repo.discover;h.repo.discover=async(...args)=>{entered.resolve();await release.promise;return discover(...args);};const api=h.create(),start=api.start();await entered.promise;assertAvailability(h,api,'starting');const stop=api.stop();
 try{assertAvailability(h,api,'stopping');assert.equal(h.timers.size,0);}finally{release.resolve();await Promise.all([start,stop]);}assertAvailability(h,api,'stopped');assert.equal(h.timers.size,0);
});
test('ordinary-only deployment never claims or mutates a full-simulation job',async()=>{
 const h=fixture([job('full-job','full')]),original=structuredClone(h.state.jobs);
 const create=h.options.createBranches;
 h.options.ordinaryOnly=true;
 h.options.createBranches=deps=>({ordinary:create(deps).ordinary});
 assert.deepEqual(await h.create().tick(),{status:'idle'});
 assert.deepEqual(h.state.jobs,original);
 assert.equal(h.state.audits.length,0);
});

const pollOnce=async h=>{
 const polls=[...h.timers.values()].filter(t=>t.ms===1000);
 assert.equal(polls.length,1);polls[0].fn();await new Promise(setImmediate);
};
const connectionDrop=()=>Object.assign(Error('PRIVATE_DATABASE_SECRET'),{code:'P2010',meta:{code:'08006',message:'PRIVATE_DB_HOST'}});
async function pollingFixture(){
 const h=fixture([]),events=[];
 h.options.diagnostic=event=>events.push(event);
 const api=h.create();await api.start();await new Promise(setImmediate);
 const discover=h.repo.discover;
 h.repo.discover=async()=>{throw connectionDrop();};
 await pollOnce(h);
 assertAvailability(h,api,'unavailable');
 assert.equal(h.timers.size,1,'a transient discovery failure must retain a single recovery timer');
 await assert.rejects(api.tick(),e=>e.code==='ANALYSIS_JOB_CONSUMER_UNAVAILABLE');
 return{h,api,events,discover};
}
test('transient read-only discovery outage recovers after a probe, without duplicating the job or exposing database details',async()=>{
 const {h,api,events,discover}=await pollingFixture();
 h.state.jobs.push(job());h.repo.discover=discover;
 await pollOnce(h);assertAvailability(h,api,'ready');assert.equal(h.state.jobs[0].status,'queued');
 await pollOnce(h);await pollOnce(h);
 assert.equal(h.state.jobs[0].status,'completed');assert.equal(h.state.jobs[0].compute_attempt,1);
 assert.deepEqual(events,[{event:'ANALYSIS_DISCOVERY_RETRY',code:'08006',retrySeconds:1},{event:'ANALYSIS_DISCOVERY_RECOVERED'}]);
 assert.doesNotMatch(JSON.stringify(events),/PRIVATE|tenant|actor|job_id/);
 await api.stop();assert.equal(h.timers.size,0);
});
test('discovery retries back off to 30 seconds and cannot overlap, resume or claim during stop',async()=>{
 const {h,api,events}=await pollingFixture();
 let calls=0;
 h.repo.discover=async()=>{calls++;throw Object.assign(Error('PRIVATE'),{code:'P2024'});};
 for(const delay of [1,2,4,8,16,30,30]){
  const before=calls;
  for(let i=1;i<delay;i++)await pollOnce(h);
  assert.equal(calls,before);await pollOnce(h);assert.equal(calls,before+1);assertAvailability(h,api,'unavailable');
 }
 const hold=deferred();h.repo.discover=async()=>{calls++;return hold.promise;};
 for(let i=0;i<35;i++)await pollOnce(h);
 assert.equal(calls,8);assertAvailability(h,api,'unavailable');
 const pending=api.stop();assertAvailability(h,api,'stopping');hold.resolve([]);await pending;
 assertAvailability(h,api,'stopped');assert.equal(h.timers.size,0);
 assert.equal(events.some(v=>v.event==='ANALYSIS_DISCOVERY_RECOVERED'),false);
});
test('read-only recovery rechecks every tenant, rejects invalid candidates and never retries permission failures',async()=>{
 for(const fault of ['permission','invalid']){
  const {h,api,events}=await pollingFixture();
  h.repo.discover=async()=>{if(fault==='permission')throw Object.assign(Error('PRIVATE'),{code:'P2010',meta:{code:'42501'}});return [{tenant_id:'other'}];};
  await pollOnce(h);assertAvailability(h,api,'unavailable');assert.equal(h.timers.size,0);
  assert.equal(events.at(-1).event,'ANALYSIS_CONSUMER_HALTED');assert.doesNotMatch(JSON.stringify(events),/PRIVATE/);await api.stop();
 }
});
test('a connection failure while claiming is not a read-only retry and revoked actors stay blocked after discovery recovers',async()=>{
 for(const revoked of [true,false]){
  const {h,api,discover}=await pollingFixture();h.repo.discover=discover;h.revoked=revoked;h.state.jobs.push(job());
  if(!revoked)h.repo.lock=async()=>{throw connectionDrop();};
  await pollOnce(h);await pollOnce(h);
  assert.equal(h.state.nativeWrites,0);assert.equal(h.state.jobs[0].status,revoked?'blocked':'queued');
  assertAvailability(h,api,revoked?'ready':'unavailable');await api.stop();
 }
});
test('all configured tenants must be healthy before reopening, and explicit start cannot bypass retry',async()=>{
 const h=fixture([]),seen=[];h.options.deployment.allowedTenantIds.push('tenant2');h.options.diagnostic=()=>{};
 const api=h.create();await api.start();await new Promise(setImmediate);
 let down=true;
 h.repo.discover=async(_p,tenant)=>{seen.push(tenant);if(tenant==='tenant2'&&down)throw connectionDrop();return [];};
 await pollOnce(h);await pollOnce(h);
 assertAvailability(h,api,'unavailable');await assert.rejects(api.start(),e=>e.code==='ANALYSIS_JOB_CONSUMER_UNAVAILABLE');
 assert.deepEqual(seen,['tenant','tenant2','tenant','tenant2']);
 down=false;await pollOnce(h);assertAvailability(h,api,'unavailable');await pollOnce(h);
 assertAvailability(h,api,'ready');assert.equal(seen.length,6);await api.stop();
});
test('startup outage still fails admission and stopping in-flight background discovery cannot reschedule',async()=>{
 const h=fixture([]),discover=h.repo.discover,hold=deferred();h.repo.discover=async()=>{throw connectionDrop();};
 const api=h.create();await assert.rejects(api.start(),e=>e.code==='ANALYSIS_JOB_CONSUMER_UNAVAILABLE');
 assert.equal(h.timers.size,0);h.repo.discover=discover;await api.start();await new Promise(setImmediate);
 h.repo.discover=async()=>{await hold.promise;throw connectionDrop();};await pollOnce(h);
 const pending=api.stop();hold.resolve();await pending;
 assertAvailability(h,api,'stopped');assert.equal(h.timers.size,0);
});
test('a closed read-only discovery transaction must pass a new probe before admission',async()=>{
 const {h,api,events,discover}=await pollingFixture();
 h.repo.discover=async()=>{throw Object.assign(Error('PRIVATE'),{code:'P2028'});};
 await pollOnce(h);
 assertAvailability(h,api,'unavailable');
 assert.equal(events.at(-1).code,'P2028');
 h.repo.discover=discover;
 for(let i=0;i<2;i++)await pollOnce(h);
 assertAvailability(h,api,'ready');assert.equal(h.state.jobs.length,0);
 await api.stop();
});
