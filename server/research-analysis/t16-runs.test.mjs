import test from 'node:test';import assert from 'node:assert/strict';
import {createT16Runs} from './t16-runs.mjs';
test('Study resolution commits before Methods invocation and client values cannot become analysis inputs',async()=>{
 let active=false,calls=0;const context={tenantId:'tenant',studyGroupId:'group',executionProjectId:'project'},user={tenantId:'tenant',accountId:'actor',authVersion:1};
 const studies={withResearchStudyTransaction:async(_u,_s,_p,fn)=>{active=true;try{return await fn({},context);}finally{active=false;}}};
 const methods={createFromWorkbench:async(u,input)=>{assert(!active);assert.equal(u.researchProjectId,'project');assert.deepEqual(input.input,{studyId:'study',snapshotId:'snapshot'});calls++;return{id:'run',status:'needs_review'};}};
 const api=createT16Runs({studies,methods});const result=await api.create(user,'study',{requestKey:'request-1234',snapshotId:'snapshot'});assert.equal(calls,1);assert.deepEqual(result.receipt,{requestKey:'request-1234',action:'analysis.run.create',targetId:'study',runId:'run'});
 await assert.rejects(api.create(user,'study',{requestKey:'request-2345',snapshotId:'snapshot',rows:[1]}));assert.equal(calls,1);
});
test('receipt lookup is actor and Study bound and unknown never invokes creation',async()=>{
 let where,creates=0;const studies={withResearchStudyTransaction:async(_u,_s,_p,fn)=>fn({researchMethodRun:{findFirst:async args=>{where=args.where;return null;}}},{tenantId:'tenant',studyGroupId:'group',executionProjectId:'project'})};
 const api=createT16Runs({studies,methods:{createFromWorkbench:async()=>{creates++;}}});await assert.rejects(api.receipt({tenantId:'tenant',accountId:'actor'},'study','unknown-key'),e=>e.status===404);assert.equal(where.accountId,'actor');assert.deepEqual(where.inputSummary,{path:['studyId'],equals:'study'});assert.equal(creates,0);
});
test('capabilities are exact Study/run permission metadata from Methods without exposing Run outputs',async()=>{
 let active=false,where,called=0;const studies={withResearchStudyTransaction:async(_u,_s,_p,fn)=>{active=true;try{return await fn({researchMethodRun:{findFirst:async args=>{where=args.where;return{id:'run'};}}},{tenantId:'tenant',studyGroupId:'group',executionProjectId:'project'});}finally{active=false;}}};
 const methods={getDescriptiveCapabilities:async(user,runId)=>{assert(!active);assert.equal(user.researchProjectId,'project');assert.equal(runId,'run');called++;return{runId,status:'cancelled',reviewStatus:'pending_review',capabilities:{canReview:false,canCancel:true},outputs:{private:1},sourceHash:'private'};}};
 const api=createT16Runs({studies,methods}),result=await api.capabilities({tenantId:'tenant',accountId:'actor'},'study','run');
 assert.deepEqual(result,{studyId:'study',runId:'run',status:'cancelled',reviewStatus:'pending_review',capabilities:{canReview:false,canCancel:true}});assert.deepEqual(where.inputSummary,{path:['studyId'],equals:'study'});assert.equal(where.skillKey,'descriptive-statistics');assert.equal(called,1);
 methods.getDescriptiveCapabilities=async()=>({runId:'other',status:'cancelled',reviewStatus:'pending_review',capabilities:{canReview:true,canCancel:true}});await assert.rejects(api.capabilities({},'study','run'),e=>e.status===503);
 methods.getDescriptiveCapabilities=async()=>({runId:'run',status:'cancelled',reviewStatus:'pending_review',capabilities:{canReview:'true',canCancel:true}});await assert.rejects(api.capabilities({},'study','run'),e=>e.status===503);
});

test('capabilities adapter refuses missing or non-string current state instead of inventing cancel recovery',async()=>{
 const studies={withResearchStudyTransaction:async(_u,_s,_p,fn)=>fn({researchMethodRun:{findFirst:async()=>({id:'run'})}},{tenantId:'tenant',studyGroupId:'group',executionProjectId:'project'})};
 for(const state of [{},{status:true,reviewStatus:'pending_review'},{status:'cancelled',reviewStatus:null}]){
  const api=createT16Runs({studies,methods:{getDescriptiveCapabilities:async()=>({runId:'run',...state,capabilities:{canReview:true,canCancel:true}})}});
  await assert.rejects(api.capabilities({},'study','run'),error=>error.status===503);
 }
});

test('S06 filters by a single snapshot inside Study scope before checking each result',async()=>{
 let query;
 const checked=[];
 const scope={tenantId:'tenant',studyGroupId:'group',executionProjectId:'project'};
 const studies={withResearchStudyTransaction:async(_u,_s,_p,fn)=>fn({researchMethodRun:{findMany:async args=>{query=args;return [{id:'run'}];}}},scope)};
 const methods={getDescriptiveListItem:async(u,id)=>{checked.push(id);return{id,analysisState:'blocked'};}};
 const api=createT16Runs({studies,methods});
 for(const snapshotId of [null,'','   ',['x'],'x/y',17])await assert.rejects(api.list({},'study',{snapshotId}));
 await assert.rejects(api.list({},'study',{snapshotId:'s',overview:true}));
 assert.equal(query,undefined);
 const rows=await api.list({},'study',{snapshotId:'s'});
 assert.deepEqual(query.where,{tenantId:'tenant',studyGroupId:'group',researchProjectId:'project',skillKey:'descriptive-statistics',inputSummary:{path:['studyId'],equals:'study'},AND:[{inputSummary:{path:['snapshotId'],equals:'s'}}]});
 assert.deepEqual(checked,['run']);
 assert.deepEqual(rows,{studyId:'study',snapshotId:'s',limit:50,items:[{id:'run',analysisState:'blocked'}]});
 assert.equal(Object.hasOwn(await api.list({},'study'),'snapshotId'),false);
 assert.equal(query.where.AND,undefined);
 await assert.rejects(api.list({},'study',{latest:true}));
 const latest=await api.list({},'study',{snapshotId:'s',latest:true});
 assert.equal(latest.limit,1);
 assert.equal(query.take,1);
 assert.deepEqual(query.orderBy,[{createdAt:'desc'},{id:'desc'}]);
 methods.getDescriptiveListItem=async()=>({id:'another'});
 await assert.rejects(api.list({},'study',{snapshotId:'s'}),e=>e.status===404);
 methods.getDescriptiveListItem=async()=>{throw Object.assign(Error('denied'),{status:403});};
 await assert.rejects(api.list({},'study',{snapshotId:'s'}),e=>e.status===403);
});

test('run author cannot review even as admin after session change, while historical receipts remain readable',async()=>{
 const owner={tenantId:'t',accountId:'author',isTenantAdmin:true,authVersion:4};
 const reviewer={...owner,accountId:'other'};
 let operator=owner.accountId,writes=0;
 const db={researchMethodRun:{findFirst:async({select})=>{assert.equal(select.accountId,true);return{id:'run',accountId:operator};}}};
 const studies={withResearchStudyTransaction:(_user,_id,_op,fn)=>fn(db,{tenantId:'t',studyGroupId:'g',executionProjectId:'p'})};
 const command={requestKey:'review-idempotency',conclusion:'confirmed',comment:'已复算'};
 const methods={
  getDescriptiveCapabilities:async()=>({runId:'run',status:'needs_review',reviewStatus:'pending_review',capabilities:{canReview:true,canCancel:true}}),
  review:async user=>{assert.equal(user.accountId,reviewer.accountId);writes++;return{status:'completed'};},
  getDescriptiveReviewReceipt:async(_user,_id,requestKey)=>({receipt:{requestKey}}),
 };
 const runs=createT16Runs({studies,methods});
 assert.deepEqual((await runs.capabilities(owner,'study','run')).capabilities,{canReview:false,canCancel:true});
 assert.equal((await runs.capabilities(reviewer,'study','run')).capabilities.canReview,true);
 for(const conclusion of ['confirmed','returned','needs_input'])
  await assert.rejects(runs.review(owner,'study','run',{...command,conclusion}),e=>e.status===403&&e.code==='METHOD_INDEPENDENT_REVIEW_REQUIRED');
 assert.equal((await runs.reviewReceipt(owner,'study','run',command.requestKey)).receipt.requestKey,command.requestKey);
 assert.equal(writes,0);
 assert.equal((await runs.review(reviewer,'study','run',command)).status,'completed');
 operator=null;
 assert.equal((await runs.capabilities(reviewer,'study','run')).capabilities.canReview,false);
 await assert.rejects(runs.review(reviewer,'study','run',command),e=>e.status===403);
 assert.equal(writes,1);
});
