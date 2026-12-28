import test from 'node:test';
import assert from 'node:assert/strict';
import {featurePersonnel,personnelIssues} from './feature-personnel.mjs';

const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'study'};
const setup={collectorId:'researcher',reviewerId:'admin'};
function scenario(){
 const role={menuPermissions:['workbench','subjects','data','knowledge'],
  buttonPermissions:['study.execute','form.fill','data.upload','data.analyze','knowledge.edit','chat.use']};
 const state={
  project:true,entitlement:true,permissions:role,tools:['file.read'],
  grants:[{scopeKey:'*',enabled:true}],
  accounts:[
   {id:'researcher',role:'researcher',isTenantAdmin:false,displayName:'研究人员',studyGroupMemberships:[{role}]},
   {id:'admin',role:'tenant_admin',isTenantAdmin:true,displayName:'审核人员',studyGroupMemberships:[]}
  ]
 };
 const tx={
  researchProject:{findFirst:async({where})=>{
   assert.deepEqual(where,{id:'study',tenantId:'tenant',studyGroupId:'group',status:'active',studyGroup:{tenantId:'tenant',status:'active'}});
   return state.project;
  }},
  tenantFeatureEntitlement:{findFirst:async({where})=>{
   assert.deepEqual(where,{tenantId:'tenant',featureKey:'study_operations',enabled:true});
   return state.entitlement;
  }},
  account:{findMany:async({where,select})=>{
   assert.deepEqual(where.tenant,{status:'active'});
   assert.equal(where.tenantId,scope.tenantId);assert.equal(where.status,'active');
   const [admin,member]=where.OR;
   assert.deepEqual(admin,{role:'tenant_admin',isTenantAdmin:true});
   assert.deepEqual(member.researchProjectMemberships.some,{...scope,status:'active'});
   assert.deepEqual(member.studyGroupMemberships.some,{tenantId:'tenant',studyGroupId:'group',status:'active',role:{tenantId:'tenant',status:'active'}});
   assert.deepEqual(select.studyGroupMemberships.where,member.studyGroupMemberships.some);
   return state.accounts.filter(a=>!where.id||where.id.in.includes(a.id));
  }},
  agentConfig:{findFirst:async({where,orderBy})=>{
   assert.deepEqual(where,{tenantId:'tenant',agentId:'tenant-kb-research',active:true,archivedAt:null,
    agent:{tenantId:'tenant',status:'active',type:'research'}});
   assert.deepEqual(orderBy,{version:'desc'});
   return state.tools?{tools:state.tools}:null;
  }},
  agentAccess:{findMany:async({where})=>{
   assert.equal(where.tenantId,'tenant');assert.equal(where.agentId,'tenant-kb-research');
   return state.grants.filter(g=>where.scopeKey.in.includes(g.scopeKey));
  }}
 };
 return {tx,state};
}

test('approved ability requires a current active role, group, study and Agent and only projects id and display name',async()=>{
 const {tx,state}=scenario();
 const owner={id:'researcher',name:'研究人员'},admin={id:'admin',name:'审核人员'};
 assert.deepEqual(await featurePersonnel(tx,scope),{collectors:[owner,admin],reviewers:[admin]});
 assert.deepEqual(await personnelIssues(tx,scope,setup),[]);
 assert.deepEqual(await personnelIssues(tx,scope,{collectorId:'admin',reviewerId:'admin'}),['pair_independent']);
 assert.deepEqual(await personnelIssues(tx,scope,{collectorId:'researcher',reviewerId:'researcher'}),['pair_reviewer','pair_independent']);
 assert.deepEqual(await personnelIssues(tx,scope,{}),['pair_collector','pair_reviewer']);
 for(const key of ['entitlement','project']){
  state[key]=false;
  assert.deepEqual(await featurePersonnel(tx,scope),{collectors:[],reviewers:[]});
  state[key]=true;
 }
 assert.deepEqual(await featurePersonnel(tx,{...scope,researchProjectId:undefined}),{collectors:[],reviewers:[]});
});

test('revoked menu or button permission cannot be retained by a previous assignment',async()=>{
 for(const key of ['buttonPermissions','menuPermissions']){
  for(const permission of scenario().state.permissions[key]){
   const {tx,state}=scenario();
   state.permissions[key]=state.permissions[key].filter(k=>k!==permission);
   assert.deepEqual(await personnelIssues(tx,scope,setup),['pair_collector'],permission);
  }
 }
 const {tx,state}=scenario();
 state.accounts.pop();
 assert.deepEqual(await personnelIssues(tx,scope,setup),['pair_reviewer']);
});

test('specific Agent denial wins, explicit grant overrides wildcard, missing file tool disables collection only',async()=>{
 const {tx,state}=scenario();
 state.grants.push({scopeKey:'researcher',enabled:false});
 assert.deepEqual(await personnelIssues(tx,scope,setup),['pair_collector']);
 state.grants=[{scopeKey:'*',enabled:false},{scopeKey:'researcher',enabled:true}];
 assert.deepEqual(await personnelIssues(tx,scope,setup),[]);
 for(const value of [null,[],['file.upload'],'file.read']){
  state.tools=value;
  assert.deepEqual(await personnelIssues(tx,scope,setup),['pair_collector']);
 }
});

if(process.env.RH_FEATURE_PERSONNEL_PG_TEST==='1')test('guarded PG fixture verifies an actual uploader and independently authorized reviewer',async()=>{
 const {withFeatureFlowFixture,featureController}=await import('../research-analysis/feature-flow-fixture.mjs');
 await withFeatureFlowFixture(async f=>{
  const {scope,tx}=f;
  const selected={collectorId:f.owner.accountId,reviewerId:f.admin.accountId};
  const people=await featurePersonnel(tx,scope);
  const call=await featureController(f);
  const candidates=await call(f.admin,'featurePeople');
  assert.equal(candidates.studyId,f.studyId);
  assert.deepEqual(candidates.collectors,people.collectors);
  assert.deepEqual(candidates.reviewers,people.reviewers);
  await assert.rejects(call(f.owner,'featurePeople'),err=>[403,404].includes(err.getStatus?.()));
  assert.deepEqual(people.collectors.map(x=>x.id),[selected.collectorId]);
  assert.deepEqual(people.reviewers.map(x=>x.id),[selected.reviewerId]);
  assert.deepEqual(await personnelIssues(tx,scope,selected),[]);
  for(const k of ['tenantId','studyGroupId','researchProjectId']){
   assert.deepEqual(await personnelIssues(tx,{...scope,[k]:'not-the-same'},selected),['pair_collector','pair_reviewer']);
  }
  assert.deepEqual(await personnelIssues(tx,scope,{...selected,reviewerId:selected.collectorId}),['pair_reviewer','pair_independent']);
 },{fixedPair:true});
});
