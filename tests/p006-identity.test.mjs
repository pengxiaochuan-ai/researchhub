import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountAccess} from '../server/wp02/account-service.mjs';
import {createAccountAccessClient} from '../src/account-session.js';

const user={accountId:'u',tenantId:'t',authVersion:3};
const base={id:'u',username:'admin@example.org',role:'tenant_admin',isTenantAdmin:true,displayName:'管理账号',emailNormalized:null,emailVerifiedAt:null,updatedAt:new Date(),authVersion:3};
function service(account){
 const tx={$queryRawUnsafe:async(sql,id,tenant)=>{
  assert.match(sql,/username,"isTenantAdmin"/);
  assert.match(sql,/WHERE id=\$1 AND "tenantId"=\$2 AND status='active'/);
  return tenant===user.tenantId&&id===account.id?[account]:[];
 }};
 return createAccountAccess({config:{},db:{tenantId:user.tenantId,transaction:fn=>fn(tx)},registerAdmissionInTransaction:()=>{}});
}
function client(data){
 return createAccountAccessClient({enabled:true,accountId:user.accountId,fetchImpl:async path=>{
  assert.equal(path,'/api/account-access/profile');
  return Response.json(data);
 }});
}

test('P006 separates an email-shaped login, tenant administrator status and verified reset contact',async()=>{
 for(const update of [{},{emailNormalized:'unverified@example.org'},{emailVerifiedAt:new Date()}]){
  const data=await service({...base,...update}).readProfile({user});
  const profile=await client(data).readProfile();
  assert.equal(profile.username,base.username);
  assert.equal(profile.isTenantAdmin,true);
  assert.equal(profile.email,null);
  assert.equal(profile.emailVerified,false);
  assert(!JSON.stringify(data).includes('unverified@example.org'));
 }
 const inconsistent=await service({...base,role:'researcher'}).readProfile({user});
 assert.equal(inconsistent.isTenantAdmin,false);
 assert.equal(inconsistent.role,undefined);
 const verified=await service({...base,isTenantAdmin:false,emailNormalized:'verified@example.org',emailVerifiedAt:new Date()}).readProfile({user});
 const profile=await client(verified).readProfile();
 assert.equal(profile.email,'verified@example.org');
 assert.equal(profile.emailVerified,true);
 assert.equal(profile.isTenantAdmin,false);
 assert.equal(profile.username,base.username);
});

test('P006 rejects mismatched owner, stale auth, invalid verification and profile privilege writes',async()=>{
 const api=service(base);
 for(const update of [{accountId:'other'},{tenantId:'other'},{authVersion:4}])
  await assert.rejects(api.readProfile({user:{...user,...update}}),{status:401});
 const data=await api.readProfile({user});
 for(const update of [{accountId:'other'},{emailVerified:true},{email:'other@example.org'},{isTenantAdmin:'true'}])
  await assert.rejects(client({...data,...update}).readProfile(),{code:'WP02_INVALID_RESPONSE'});
 const values={baseVersion:data.baseVersion,displayName:'研究账号',requestKey:'profile-issue-test'};
 for(const update of [{isTenantAdmin:true},{username:'test'},{emailVerified:true}]){
  await assert.rejects(api.updateProfile({user},{...values,...update}));
  await assert.rejects(client(data).updateProfile({...values,...update}),{code:'WP02_INVALID_RESPONSE'});
 }
});
