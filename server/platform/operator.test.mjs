import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operateLocalIdentity, operatorIdFor } from './operator.mjs';
import { isPlatformOperator, withoutPlatformOperators } from './operator-scope.mjs';
import { createHubSession } from '../auth/session.mjs';
import { createGovernanceUsers } from '../governance-users/service.mjs';
import { createAccountQuotaAdmin } from '../billing/account-quota-admin.mjs';
import { createAccountAccess } from '../wp02/account-service.mjs';

const tenantId = 'synthetic-tenant';
const request = { action:'grant', tenantId, account:'synthetic.manager', actor:'ops.user', reason:'合成验证' };

function fixture() {
  const events = [], locks = [];
  let row;
  const tx = {
    $executeRaw: async (_, key) => locks.push(key),
    tenant:{findFirst:async()=>({status:'active'})},
    account:{
      findFirst:async()=>row,
      create:async({ data })=>{ assert.equal(row,undefined);row={...data,authVersion:0}; },
      updateMany:async({ where,data })=>{
        assert.ok(Object.entries(where).every(([k,v])=>row[k]===v));
        row.status=data.status;
        row.authVersion+=data.authVersion.increment;
        return {count:1};
      }
    },
    auditLog:{
      findFirst:async({where})=>events.find(event=>event.action===where.action&&event.target===where.target),
      create:async({data})=>events.push(data)
    }
  };
  const lock = (_, id) => locks.push(id);
  return { call:patch=>operateLocalIdentity({tx,tenantId,lock},{...request,...patch}), events,locks,get row(){return row;} };
}

test('开通仅新建专用身份，重复操作幂等，保留停用审计', async()=>{
  const f=fixture();
  assert.equal((await f.call({ action:'status' })).status,'missing');
  assert.deepEqual(f.locks,[]);
  const first=await f.call();
  assert.deepEqual(f.locks,[tenantId,'aisci-account-create:'+tenantId]);
  assert.equal(first.operatorId,operatorIdFor(tenantId,request.account));
  assert.notEqual(first.operatorId,operatorIdFor('other',request.account));
  assert.equal(isPlatformOperator(f.row),true);
  assert.equal(f.row.username.includes('@'),false);
  assert.equal(f.row.emailNormalized,null);
  assert.equal(f.row.emailVerifiedAt,null);
  assert.match(f.row.passwordHash,/^!no-login!/);
  assert.equal((await f.call()).changed,false);
  assert.equal((await f.call({action:'revoke'})).status,'disabled');
  assert.equal((await f.call({action:'revoke'})).changed,false);
  assert.equal((await f.call({action:'status'})).status,'disabled');
  assert.equal(f.row.authVersion,1);
  assert.equal((await f.call()).status,'active');
  assert.equal(f.row.authVersion,2);
  assert.deepEqual(f.events.map(e=>e.action),['platform.operator.grant','platform.operator.revoke','platform.operator.grant']);
  assert.equal(JSON.stringify(f.events).includes(f.row.passwordHash),false);
});

test('拒绝跨租户、指定既有 ID、角色注入、来源冲突和无审计变更', async()=>{
  const f=fixture();
  for (const bad of [{tenantId:'elsewhere'},{id:'target'},{role:'researcher'},{actor:''},{account:'*'},{reason:''}]) {
    await assert.rejects(f.call(bad), {operatorCode:'PLATFORM_OPERATOR_REQUEST_INVALID'});
  }
  await assert.rejects(f.call({action:'revoke'}), {operatorCode:'PLATFORM_OPERATOR_NOT_FOUND'});
  await f.call();
  f.events.length=0;
  await assert.rejects(f.call({action:'revoke'}),{operatorCode:'PLATFORM_OPERATOR_UNVERIFIED'});
  f.row.role='researcher';
  assert.equal(isPlatformOperator(f.row),false);
  await assert.rejects(f.call({action:'revoke'}),{operatorCode:'PLATFORM_OPERATOR_CONFLICT'});
  assert.equal(f.row.status,'active');
  assert.equal(isPlatformOperator({...f.row,role:'platform_admin',id:'historical'}),false);
});

test('专用账号即使有登录声明也不能签发科研会话，原平台身份规则保留', async()=>{
  const f=fixture();
  await f.call();
  const account={...f.row,tenant:{status:'active'}};
  const session=createHubSession({
    scope:{product:'researchhub',deploymentId:'bound',allowedTenantIds:[tenantId]},
    transaction:fn=>fn({account:{findFirst:async()=>account}}),
    jwt:{signAsync:async()=> 'issued'},
  });
  const issue=()=>session.issue({accountId:account.id,tenantId,authVersion:account.authVersion});
  await assert.rejects(issue(),{status:401});
  account.id='historical';
  account.username='previous.identity';
  assert.equal((await issue()).token,'issued');
});

test('G02 账号目录、账号详情、账号额度管理均排除专用身份', async()=>{
  const f=fixture();
  await f.call();
  const admin={accountId:'admin',tenantId,authVersion:0};
  const check=where=>{
    assert.equal(where.tenantId,tenantId);
    assert.deepEqual(where.NOT,withoutPlatformOperators.NOT);
    assert.ok(f.row.id.startsWith(where.NOT.id.startsWith));
    assert.ok(f.row.username.startsWith(where.NOT.username.startsWith));
    assert.equal(f.row.role,where.NOT.role);
  };
  const tx={
    $executeRaw:async()=>{},
    $queryRawUnsafe:async()=>[],
    account:{
      findFirst:async({where})=>{
        if(where.id==='admin')return {id:'admin',role:'tenant_admin',isTenantAdmin:true};
        check(where);return null;
      },
      findMany:async({where})=>{check(where);return [];},
      count:async({where})=>{check(where);return 0;}
    }
  };
  const users=createGovernanceUsers({transact:(_,fn)=>fn(tx)});
  assert.equal((await users.accounts(admin)).total,0);
  await assert.rejects(users.detail(admin,f.row.id),{status:404});
  const quotas=createAccountQuotaAdmin({transaction:fn=>fn(tx),actor:async()=>{}});
  await assert.rejects(quotas.accountQuota(admin,f.row.id),{status:404});
});

test('WP02 普通注册只计算业务席位，重置不接受平台占位身份', async()=>{
  const f=fixture();
  await f.call();
  let action='register',checkedCount=0,checkedReset=0;
  const tx={
    $executeRawUnsafe:async()=>{},
    $queryRawUnsafe:async sql=>sql.includes('FROM account_action_challenge') ? [{
      purpose:action,accountId:f.row.id,accountAuthVersion:0,expiresAt:new Date(Date.now()+60000),
      deliveryStatus:'captured',email:'test@example.test',id:'challenge'
    }] : sql.includes('INSERT INTO wp02_request_window') ? [{count:1}] : [],
    account:{
      count:async({where})=>{ assert.deepEqual(where,{tenantId,...withoutPlatformOperators,capabilities:{none:{tenantId,key:'researchhub.account.restore',effect:'revoke'}}});checkedCount++;return 0; },
      findFirst:async({where})=>{assert.deepEqual(where.NOT,withoutPlatformOperators.NOT);checkedReset++;return null;}
    },
    tenant:{findUnique:async()=>({quotaSeats:1})},
    auditLog:{createMany:async()=>{}}
  };
  const api=createAccountAccess({config:{mode:'capture'},db:{tenantId,transaction:fn=>fn(tx)},bcrypt:{hash:async()=>''},
    secret:'synthetic',registerAdmissionInTransaction:async()=>{}});
  const input={token:'t'.repeat(43),requestKey:'registration-test',password:'synthetic-only-password'};
  assert.deepEqual(await api.confirmRegistration({},{...input,displayName:'合成用户'}),{created:true});
  action='reset';
  await assert.rejects(api.confirmReset({ip:'test'},input),{code:'WP02_INVALID_TOKEN'});
  assert.equal(checkedCount,1);
  assert.equal(checkedReset,1);
});
