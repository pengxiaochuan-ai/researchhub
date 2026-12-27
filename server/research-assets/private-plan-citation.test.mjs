import assert from 'node:assert/strict';
import test from 'node:test';
import {assetDigest} from '../../scripts/research-assets-registration-contract.mjs';
import {buildReportSourceRegistration} from './report-source.mjs';
import {createPrivatePlanReader,privateReportPolicy} from './private-plan-citation.mjs';
const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'source'};
const p={...scope,accountId:'owner',role:'researcher',displayName:'合成作者',authVersion:3};
const user={...p,researchProjectId:'target'};
const md='# 合成报告\n\n仅供合成验证。\n\n本段不应出现在引用中。',contentHash=assetDigest(md);
const target={studyId:'study',reportId:'rh-formal-report-native',version:1,contentHash};
const data={artifact:{...scope,id:target.reportId,ownerAccountId:p.accountId,typeKey:'analysis_report',status:'released',currentVersionNo:1,title:'合成报告'},version:{id:'v1',versionNo:1,contentMd:md,contentHash},basis:{studyId:'study',snapshotId:'snap'},source:{id:'run'}};
const notes={purpose:'方法核对',limitations:'仅限本人',rightsEvidence:'合成授权',requestKey:'report-create'};
const assetId='rhab-example';
const now=Date.parse('2026-12-21T00:00:00Z');
const make=()=>({
 registry:{...scope,ownerAccountId:p.accountId,assetId,kind:'publication',workingVersionNo:1,approvedVersionNo:1,workingState:'approved'},
 events:[{type:'reviewed',actorAccountId:'independent',version:1,revision:3},{type:'released',version:1,revision:4,actorAccountId:'independent',discoveryRecipients:[p.accountId],expiresAt:new Date(now+3600000).toISOString()}],
 policies:[{version:1,policyHash:assetDigest('policy'),metadata:{title:'合成报告',...notes},rightsEvidence:notes.rightsEvidence,sourceValid:true,sourceKind:'artifact',sourceBindings:[{kind:'artifact',id:target.reportId,version:1,contentHash}],artifactVersionId:'asset-v1',contentHash,discoveryRecipientCeiling:[p.accountId]}],
});
test('private report reuse requires an explicit author option and never accepts client recipients',()=>{
 const register=x=>buildReportSourceRegistration({...notes,...x},data,p,target);
 assert.deepEqual(register({}).policy.discoveryRecipients,[]);
 assert.deepEqual(register({privateCitation:true}).policy.discoveryRecipients,['owner']);
 for(const x of [{privateCitation:'yes'},{privateCitation:['other']},{privateCitation:true,discoveryRecipients:['other']}])assert.throws(()=>register(x));
});
test('independent approval and active owner-only publication of the exact report version are mandatory',()=>{
 assert(privateReportPolicy(make(),p,1,now));
 for(const mutate of [r=>r.events[0].actorAccountId='owner',r=>r.events.splice(0,1),r=>r.events.pop(),r=>r.events[1].expiresAt=new Date(now).toISOString(),r=>r.events.push({type:'withdrawn',version:1,revision:5}),r=>r.events[1].discoveryRecipients.push('stranger'),r=>r.policies[0].discoveryRecipientCeiling=[],r=>r.policies[0].sourceValid=false,r=>r.policies[0].contentHash='changed',r=>r.registry.workingVersionNo=2,r=>r.registry.workingState='in_review',r=>r.registry.ownerAccountId='stranger',r=>r.registry.tenantId='another']){
  const r=make();mutate(r);assert.equal(privateReportPolicy(r,p,1,now),null,String(mutate));
 }
});
const selection={studyGroupId:scope.studyGroupId,researchProjectId:scope.researchProjectId};
function setup(){
 const record=make(),history=[];
 const tx={
  $queryRawUnsafe:async sql=>sql.includes('current_setting')?[user]:[{id:target.studyId}],
  $executeRawUnsafe:async (sql,...args)=>{if(sql.includes('app.research_project_id'))history.push(args[1]);},
  account:{findFirst:async()=>({...p,id:p.accountId,isTenantAdmin:false,status:'active',tenant:{status:'active'}})},
  researchProject:{findFirst:async()=>({id:scope.researchProjectId,name:'源研究'})},
  studyGroupMembership:{findFirst:async()=>({status:'active',role:{status:'active',menuPermissions:['*'],buttonPermissions:['*']}})},
  researchProjectMembership:{findFirst:async()=>({status:'active'})},
  researchArtifactVersion:{findFirst:async()=>data.version}
 };
 const read=createPrivatePlanReader({records:async()=>[record],now:()=>now,readSource:async()=>({target,value:data})});
 return {record,tx,history,call:(s,actor=user,planId='plan')=>read(tx,actor,planId,s)};
}
test('authorized source returns one fixed fragment, server-bound to the target, without leaking the rest to the draft',async()=>{
 const {call,history}=setup(),options=await call(selection);
 assert.equal(options.options.length,1);
 const report={...selection,assetId,version:1};
 const {parts}=await call(report);assert.equal(parts.length,2);
 assert(!JSON.stringify(parts).includes('仅供合成验证'));
 const selected={...report,fragmentId:parts[0].id};
 const {reference,preview}=await call(selected);
 assert.equal(preview.quote,'仅供合成验证。');
 assert.equal(reference.reportId,target.reportId);
 assert.equal(reference.reviewRevision,3);
 assert(!JSON.stringify(reference).includes(preview.quote));
 assert(!JSON.stringify(preview).includes('本段不应'));
 assert.notEqual(preview.proof,(await call(selected,user,'another')).preview.proof);
 assert.equal(history.at(-1),'target');
});
test('source authorization loss, invalid IDs and changed report are denied and target scope restored',async()=>{
 const {call,tx,history,record}=setup(),report={...selection,assetId,version:1};
 for(const input of [{...report,fragmentId:'unrelated'},{...report,version:2},{...report,quote:'forged'},{...report,assetId:'rhab-other'}]){
  await assert.rejects(call(input));assert.equal(history.at(-1),'target');
 }
 await assert.rejects(call({...report,researchProjectId:'target'}));
 await assert.rejects(call(report,{...user,tenantId:'another'}));
 await assert.rejects(call(report,{...user,authVersion:4}));
 tx.researchArtifactVersion.findFirst=async()=>({...data.version,contentMd:'changed'});
 await assert.rejects(call(report));
 record.policies[0].sourceValid=false;
 assert.deepEqual(await call(selection),{options:[]});
 tx.researchProjectMembership.findFirst=async()=>null;
 await assert.rejects(call(selection));assert.equal(history.at(-1),'target');
});

import {governanceActions,governanceTransition} from '../../scripts/research-assets-governance-contract.mjs';
import {createResearchPlans} from '../../scripts/research-plan-service.mjs';
import {PLAN_MARKER} from '../../scripts/research-plan-contract.mjs';
test('independent-only private report review is enforced in both options and write',()=>{
 const r=make();Object.assign(r.registry,{workingState:'in_review',revision:2,approvedVersionNo:null,submittedVersionNo:1});
 r.events=[];
 const self={...p,isTenantAdmin:true},other={...self,accountId:'reviewer'};
 assert(!governanceActions(r,self,1,now).includes('review'));
 assert(governanceActions(r,other,1,now).includes('review'));
 const input={action:'review',version:1,expectedRevision:2,requestKey:'review-123',contentChecked:true,rightsChecked:true,policyHash:r.policies[0].policyHash,contentHash,conclusion:'approved',reason:'合成核对',selfReviewAcknowledged:true};
 assert.throws(()=>governanceTransition(r,input,self,now),{status:403});
 assert.equal(governanceTransition(r,input,other,now).next.workingState,'approved');
});
test('private draft routes seal pointers, recheck both projects and reject lost response replay or author changes',async()=>{
 const {tx,record,history}=setup();
 record.events.at(-1).expiresAt=new Date(Date.now()+3600000).toISOString();
 const block={type:PLAN_MARKER,ownerAccountId:user.accountId,sessionId:'session',kbId:'kb',stage:'protocol_draft',sources:[],operations:[]};
 block.seal=assetDigest(JSON.stringify(block));
 const saved={id:'plan',currentVersionNo:5,contentMd:'合成目标方案',contentBlocks:[block]};
 const targetTx={
  ...tx,account:{...tx.account,findUnique:async()=>({...user,status:'active',tenant:{status:'active'}})},
  session:{findFirst:async()=>({contextKey:'kb:kb'})},
  researchArtifact:{findFirst:async({where})=>where.id===saved.id&&where.researchProjectId===user.researchProjectId&&where.ownerAccountId===user.accountId?saved:null},
  researchArtifactVersion:{findFirst:async({where})=>where.artifactId===saved.id?saved:data.version,findMany:async()=>[]},
 };
 class HttpException extends Error{constructor(body,status){super(body.message);this.status=status;this.code=body.code;}}
 const decorate=()=>()=>{};
 const deps={HttpException,Controller:decorate,Get:decorate,Post:decorate,Req:decorate,Body:decorate,Param:decorate,Query:decorate,RequireStudyGroup:decorate,RequireResearchProject:decorate,RequireStudyGroupMenu:decorate,RequireStudyGroupPermission:decorate,
  withCurrentKnowledgeRead:async(_,u,fn)=>fn(targetTx),canonicalArtifactJson:JSON.stringify};
 class Retrieval{async accessibleKbIds(){return ['kb'];}}
 class Artifacts{async createVersion(actor,id,data){
  assert.equal(history.at(-1),'target');assert.equal(data.baseVersionNo,saved.currentVersionNo);
  Object.assign(saved,data);saved.currentVersionNo++;
 }}
 const plans=await createResearchPlans({ids:{tenant:user.tenantId},require:()=>deps,load:(_,name)=>name==='RetrievalService'?Retrieval:Artifacts,quota:{status:()=>({})}});
 plans.bindPrivatePlanReader(createPrivatePlanReader({records:async()=>[record],readSource:async()=>({target,value:data})}));
 const app=new plans.Controller(),req={user};
 const ref={...selection,assetId,version:1};
 const {parts}=await app.privatePreview(req,'plan',{baseVersionNo:5,selection:ref});
 const selected={baseVersionNo:5,selection:{...ref,fragmentId:parts[0].id}};
 const {proof}=await app.privatePreview(req,'plan',selected);
 const command={...selected,proof,requestKey:'new-operation'};
 await assert.rejects(app.privateCite(req,'plan',{...command,proof:'a'.repeat(64)}),{code:'PLAN_CITATION_UNAVAILABLE'});
 const result=await app.privateCite(req,'plan',command);
 assert.equal(result.privateReportCount,1);assert.equal(result.version,6);
 assert(!JSON.stringify(saved).includes('仅供合成验证'));
 assert.equal((await app.privateCite(req,'plan',command)).version,6);
 assert.equal((await app.privatePreview(req,'plan',{baseVersionNo:6,savedIndex:0})).quote,'仅供合成验证。');
 await assert.rejects(app.privatePreview({user:{...user,accountId:'other'}},'plan',{baseVersionNo:6,savedIndex:0}),{code:'PLAN_FORBIDDEN'});
 record.events.push({type:'withdrawn',revision:5,version:1});
 await assert.rejects(app.privatePreview(req,'plan',{baseVersionNo:6,savedIndex:0}),{code:'PLAN_CITATION_UNAVAILABLE'});
 await assert.rejects(app.privateCite(req,'plan',command),{code:'PLAN_CITATION_UNAVAILABLE'});
 assert.equal(saved.currentVersionNo,6);
});
