import test from 'node:test';import assert from 'node:assert/strict';
import {createAccountAccessClient,takeActionToken,safeAccountReturnTo,validateAccountForm} from '../src/account-session.js';
test('invitation preview reflects the server-approved asset role and rejects unknown role labels',async()=>{
 const value={studyGroup:{id:'g',name:'组'},researchProject:{id:'p',name:'研究'},alreadyAccepted:false,expiresAt:new Date(Date.now()+60000).toISOString(),targetRoleName:'科研资产成员'};
 const client=body=>createAccountAccessClient({enabled:true,fetchImpl:async()=>Response.json(body)});
 assert.equal((await client(value).previewInvitation({token:'a'.repeat(43)})).targetRoleName,'科研资产成员');
 await assert.rejects(client({...value,targetRoleName:'全部权限'}).previewInvitation({token:'a'.repeat(43)}));
});
test('tenant administrator context has no invented project membership role',async()=>{
 const c=createAccountAccessClient({enabled:true,fetchImpl:async()=>Response.json({studyGroup:{id:'g',name:'研究组'},researchProject:{id:'p',name:'研究'},roleName:'租户管理员',projectRoleKey:null,canInvite:true})});
 assert.equal((await c.invitationContext({groupId:'g',projectId:'p'})).projectRoleKey,null);
});
test('strict same-origin registration request is canonical and never accepts tenant or role',async()=>{let observed;const c=createAccountAccessClient({enabled:true,fetchImpl:async(path,init)=>{observed={path,...init};return Response.json({accepted:true,token:'discard'});}});assert.deepEqual(await c.requestRegistration({email:' New@Example.Test ',requestKey:'request-key'}),{accepted:true});assert.equal(observed.path,'/api/account-access/registrations');assert.equal(observed.credentials,'same-origin');assert.deepEqual(JSON.parse(observed.body),{email:'new@example.test',requestKey:'request-key'});await assert.rejects(c.requestRegistration({email:'x@example.test',requestKey:'request-key',role:'tenant_admin'}));});
test('unconfigured, failed, timed out and malformed responses never become demo success or retry',async()=>{let sent=0;const fetchImpl=async()=>{sent++;return Response.json({message:'secret'}, {status:503});};await assert.rejects(createAccountAccessClient({enabled:false,fetchImpl}).requestReset({email:'x@example.test',requestKey:'request-key'}));assert.equal(sent,0);await assert.rejects(createAccountAccessClient({enabled:true,fetchImpl}).requestReset({email:'x@example.test',requestKey:'request-key'}),e=>!e.message.includes('secret'));assert.equal(sent,1);await assert.rejects(createAccountAccessClient({enabled:true,fetchImpl:async()=>Response.json({accepted:false})}).requestReset({email:'x@example.test',requestKey:'request-key'}));});
test('action token is returned only to caller memory and immediately removed from address/history',()=>{const calls=[],location={pathname:'/pages/p004/',search:'?token=other&returnTo=https://evil.invalid',hash:'#verify='+'a'.repeat(43)};const token=takeActionToken('verify',{location,history:{replaceState:(_a,_b,url)=>calls.push(url)}});assert.equal(token,'a'.repeat(43));assert.equal(calls[0],'/pages/p004/');assert(!calls[0].includes('a'.repeat(43)));assert.equal(takeActionToken('reset',{location,history:{replaceState(){}}}),'');});
test('return navigation strips tokens, credentials and external redirects while retaining safe Study selection',()=>{assert.equal(safeAccountReturnTo('//evil.invalid/'),'/pages/p003/');assert.equal(safeAccountReturnTo('/pages/s11/?studyGroupId=g1&researchProjectId=p1&token=secret#invite=secret'),'/pages/s11/?studyGroupId=g1&researchProjectId=p1');});
test('form validation supports first error fields and the bcrypt byte boundary',()=>{assert.equal(validateAccountForm({email:'bad'},'request').email,'请填写有效的合成邮箱。');assert.equal(validateAccountForm({password:'测'.repeat(25),displayName:'合成'},'verify').password,'请减少中文或表情符号，或换用字母、数字。');assert.deepEqual(validateAccountForm({password:'valid-password-12',displayName:'合成'},'verify'),{});});
test('invitation transport pins scope headers and strips token fields from returned metadata',async()=>{let sent;const c=createAccountAccessClient({enabled:true,fetchImpl:async(path,init)=>{sent={path,init};return Response.json({id:'invite-123456',email:'r@example.test',version:2,deliveryStatus:'captured',status:'captured',expiresAt:'2026-10-26T00:00:00.000Z',createdAt:'2026-10-23T00:00:00.000Z',tokenHash:'private'});}});const result=await c.issueInvitation({groupId:'g-new',projectId:'p-new'},{email:'r@example.test',requestKey:'invite-key'});assert.equal(sent.path,'/api/member-invitations');assert.equal(sent.init.headers['X-Study-Group-Id'],'g-new');assert.equal(sent.init.headers['X-Research-Project-Id'],'p-new');assert.equal('tokenHash' in result,false);await assert.rejects(c.issueInvitation({groupId:'g-new',projectId:'p-new'},{email:'r@example.test',requestKey:'invite-key',role:'manager'}));await assert.rejects(c.listInvitations({groupId:'../other',projectId:'p-new'},{}));});

test('registration accepts a real email and rejects multi-address input',()=>{
 assert.deepEqual(validateAccountForm({email:' member@university.edu '},'request',{registration:true}),{});
 assert.equal(validateAccountForm({email:'a@university.edu,b@university.edu'},'request',{registration:true}).email,'请填写有效邮箱。');
});

test('conflicting membership and live invitation produce distinct actionable errors without resending',async()=>{
 const scope={groupId:'group',projectId:'study'};
 for(const [code,clue] of [['WP02_INVITATION_MEMBER_SCOPE','成员关系'],['WP02_INVITATION_EXISTS','邀请记录']]){
  let calls=0;
  const account=createAccountAccessClient({enabled:true,fetchImpl:async()=>{calls++;return Response.json({code},{status:409});}});
  await assert.rejects(account.issueInvitation(scope,{email:'qa@example.test',requestKey:'synth-key',recipientConsent:true,readerRoleId:'minimum'}),e=>e.code===code&&e.status===409&&e.message.includes(clue));
  assert.equal(calls,1);
 }
});
