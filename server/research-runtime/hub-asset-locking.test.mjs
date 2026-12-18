import test from 'node:test';
import assert from 'node:assert/strict';
import {createHubAssetsService} from '../hub-assets/service.mjs';
import {createHubAssetBridge} from './hub-asset-bridge.mjs';
import {runtimeProfileProjection} from './profile.mjs';

const admin={tenantId:'tenant',accountId:'admin',authVersion:1,role:'tenant_admin',isTenantAdmin:true};
const scope={tenantId:admin.tenantId,studyGroupId:'group',researchProjectId:'project'};
const study={studyId:'study',title:'合成课题'};
const account={findFirst:async()=>({...admin,id:admin.accountId})};

for(const action of ['candidates','reuseTargets']){
 test(`Hub ${action} lookup uses the locked app transaction while admin profile holds the only direct connection`,async()=>{
  const app={account,$queryRawUnsafe:async sql=>sql.includes('rh_admission.application')?[{status:'approved'}]:[]};
  const direct={account,studyGroup:{findMany:async()=>[]},researchProject:{findMany:async()=>[]}};
  const released=Promise.withResolvers(),waiting=Promise.withResolvers();
  let profile,directBusy=false;
  const elevated={async $transaction(fn){
   assert.equal(directBusy,false,'a nested direct transaction would wait for the blocked profile');
   directBusy=true;
   try{return await fn(direct);}finally{directBusy=false;}
  }};
  // Fix the interleaving with two barriers. The profile cannot release the
  // direct connection until the app transaction has finished its scope reads.
  async function lockAuthorization(tx,tenantId){
   assert.equal(tenantId,admin.tenantId);
   if(tx===direct){
    waiting.resolve();
    return released.promise;
   }
   assert.equal(tx,app);
   profile=project(admin,admin);
   await waiting.promise;
  }
  const project=runtimeProfileProjection({prisma:{elevated},scope:{allowedTenantIds:[admin.tenantId]},lockAuthorization});
  const calls=[];
  function checkScopeRead(tx,user,method){
   assert.equal(tx,app,`${method} must reuse the current transaction`);
   assert.equal(user.accountId,admin.accountId);
   assert.equal(directBusy,true);
   calls.push(method);
  }
  const bridge=createHubAssetBridge({
   tenantId:admin.tenantId,
   readScopes(user,tx){checkScopeRead(tx,user,'readScopes');return [study];},
   resolveScope(user,ref,tx){
    checkScopeRead(tx,user,'resolveScope');
    assert.equal(ref.studyId,study.studyId);
    return scope;
   },
   authorize(tx,user,target,permission){
    checkScopeRead(tx,user,permission);
    assert.equal(target,scope);
    return {...user,...scope};
   },
   readRecords(tx,user){
    checkScopeRead(tx,user,'readRecords');
    return [{registry:{assetId:'rhab-one',ownerAccountId:admin.accountId,approvedVersionNo:2},
     policies:[{version:2,sourceValid:true,metadata:{title:'合成报告'},sourceKind:'artifact',
      sourceBindings:[{kind:'artifact',id:'rh-formal-report-one',version:1,contentHash:'a'.repeat(64)}]}]}];
   },
   readBody:()=>assert.fail('no body read'),createArtifact:()=>assert.fail('no artifact write'),
  });
  const service=createHubAssetsService({
   ...bridge,tenantId:admin.tenantId,lockAuthorization,
   async transact(fn){try{return await fn(app);}finally{released.resolve();}},
  });
  const result=action==='candidates'?await service.candidates(admin,study.studyId):await service.reuseTargets(admin);
  assert.equal(result.total,1);
  assert.deepEqual(calls,action==='candidates'?['resolveScope','artifact.read','readRecords']:['readScopes','resolveScope','artifact.create']);
  assert.equal((await profile).accountId,admin.accountId);
  assert.equal(directBusy,false);
 });
}
