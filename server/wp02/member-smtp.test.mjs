import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMemberInvitations} from './invitation-service.mjs';
import {runtimeInvitationRoleAllowed} from '../research-runtime/accounts.mjs';

test('SMTP invitations bind consent, verified role, issuer and pending approval before any membership change',async()=>{
 const target={tenantId:'t',groupId:'group',projectId:'project'},user={tenantId:'t',authVersion:1,accountId:'admin'},ctx={user,...target};
 const roles=[{id:'minimal',name:'成员',dataScope:'group',menuPermissions:[],buttonPermissions:[]},
  {id:'broad',name:'成员',dataScope:'group',menuPermissions:['workbench'],buttonPermissions:[]},
  {id:'author',name:'编辑',dataScope:'group',menuPermissions:['knowledge'],buttonPermissions:['artifact.create']}];
 const sent=[],log=[],added=[];
 let invitation,approved=false;
 const tx={
  researchMemberInvitation:{findFirst:async()=>null},
  account:{findFirst:async({where})=>where.emailNormalized?null:({id:where.id,role:where.id==='admin'?'tenant_admin':'researcher',isTenantAdmin:where.id==='admin'})},
  studyGroup:{findFirst:async()=>({id:'group',name:'组'})},researchProject:{findFirst:async()=>({id:'project',name:'研究'})},
  permissionRole:{findFirst:async({where})=>roles.find(r=>r.id===where.id),findMany:async()=>roles},
  studyGroupMembership:{findFirst:async()=>null,create:async({data})=>added.push(data)},
  researchProjectMembership:{findFirst:async()=>null,create:async({data})=>added.push(data)},
  auditLog:{createMany:async({data})=>log.push(...data)},
  $queryRawUnsafe:async(sql,...args)=>{
   if(sql.includes('FROM account'))return [{id:args[0],authVersion:1,emailNormalized:'member@university.edu',emailVerifiedAt:new Date(),role:args[0]==='admin'?'tenant_admin':'researcher'}];
   if(sql.includes('wp02_request_window'))return [{count:1}];
   if(sql.includes('FROM rh_admission.application'))return [{status:approved?'approved':'pending'}];
   if(sql.includes('FROM research_member_invitation')&&invitation)return [invitation];
   return [];
  },
  $executeRawUnsafe:async(sql,...a)=>{
   if(sql.startsWith('INSERT INTO research_member_invitation')){
    const [id,tenantId,studyGroupId,researchProjectId,email,issuedBy,issuerAuthVersion,targetRoleId,tokenHash,requestKey,requestHash,createdAt,expiresAt]=a;
    invitation={id,tenantId,studyGroupId,researchProjectId,email,issuedBy,issuerAuthVersion,targetRoleId,tokenHash,requestKey,requestHash,createdAt,updatedAt:createdAt,expiresAt,version:1};
   }else if(sql.includes('SET "deliveryStatus"'))invitation.deliveryStatus=a[2];
  }
 };
 const service=bound=>createMemberInvitations({db:{tenantId:'t',transaction:fn=>fn(tx)},target:bound,secret:'synthetic',config:{mode:'smtp-registration',baseUrl:'https://hub.example.org'},allowTenantAdmin:true,readerRoleAllowed:runtimeInvitationRoleAllowed,mailer:{send:async m=>{sent.push(m);return{status:'captured'};}}});
 const manager=service(target),input={email:'member@university.edu',requestKey:'send-example',readerRoleId:'minimal',recipientConsent:true};
 assert.deepEqual((await manager.context(ctx)).readerRoles,[{id:'minimal',name:'成员',knowledge:false}]);
 for(const patch of [{recipientConsent:false},{readerRoleId:'broad'},{readerRoleId:'author'},{readerRoleId:'nonexistent'},{email:'a@example.org,b@example.org'}])await assert.rejects(manager.issue(ctx,{...input,...patch}));
 assert.equal(sent.length,0);
 await manager.issue(ctx,input);await manager.issue(ctx,input);
 assert.equal(sent.length,1);assert.equal(sent[0].recipientConsent,true);assert.equal(log[0].meta.targetRoleId,'minimal');assert.equal(log[0].meta.recipientConsent,true);
 await assert.rejects(manager.resend(ctx,invitation.id,{requestKey:'resend-now',baseVersion:1,recipientConsent:false}));
 const token=sent[0].tokenUrl.split('=')[1],receiver=service({...target,readerRoleId:invitation.targetRoleId}),subject={user:{...user,accountId:'member'}};
 assert.equal((await receiver.preview(subject,{token})).targetRoleName,'仅研究成员身份');
 const accept=()=>receiver.accept(subject,{token,requestKey:'accept-example'});
 await assert.rejects(accept(),{code:'HUB_ADMISSION_REQUIRED'});assert.equal(added.length,0);
 approved=true;roles[0].buttonPermissions=['member.manage'];
 await assert.rejects(accept(),{code:'WP02_INVITATION_UNAVAILABLE'});assert.equal(added.length,0);
 roles[0].buttonPermissions=[];
 assert.equal((await accept()).accepted,true);assert.equal(added.length,2);
 assert.equal(added[0].roleId,'minimal');assert.equal(added[1].researchProjectId,'project');assert.equal(log.at(-1).action,'wp02_member_invitation_accepted');
 assert(!JSON.stringify(log).includes(token));assert.equal(sent.length,1);
});

function preflight(){
 let utc=false;
 const tenantId='t',target={groupId:'g',projectId:'p'},ctx={...target,user:{tenantId,accountId:'manager',authVersion:1}};
 const email='case@example.org',input={email:' Case@Example.org ',requestKey:'send-first',readerRoleId:'minimal',recipientConsent:true};
 let time=Date.now();
 const record={sent:[],invitations:[],recipient:null,checks:0};
 const role={id:'minimal',dataScope:'group',menuPermissions:[],buttonPermissions:[]};
 const tx={
  account:{findFirst:async({where,select})=>{
   if(where.id)return where.id==='manager'?{role:'tenant_admin',isTenantAdmin:true}:{role:'researcher',isTenantAdmin:false};
   record.checks++;assert.deepEqual(where,{tenantId,emailNormalized:email});
   assert.deepEqual(select.studyGroupMemberships.where,{tenantId,studyGroupId:'g'});
   assert.deepEqual(select.researchProjectMemberships.where,{tenantId,researchProjectId:'p'});
   return record.recipient;
  }},
  studyGroup:{findFirst:async()=>({id:'g'})},researchProject:{findFirst:async()=>({id:'p'})},
  permissionRole:{findFirst:async()=>role},studyGroupMembership:{findFirst:async()=>null},researchProjectMembership:{findFirst:async()=>null},
  researchMemberInvitation:{findFirst:async({where})=>{
   assert.equal(where.tenantId,tenantId);assert.equal(where.studyGroupId,'g');assert.equal(where.researchProjectId,'p');assert.equal(where.email,email);
   assert.equal(where.acceptedAt,null);assert.equal(where.revokedAt,null);assert.equal(where.expiresAt.gt.getTime(),time);
   return record.invitations.find(inv=>!inv.acceptedAt&&!inv.revokedAt&&inv.expiresAt>time&&inv.id!==where.id?.not);
  }},
  auditLog:{createMany:async()=>{}},
  $queryRawUnsafe:async(sql,...args)=>{
   if(sql.includes('FROM account'))return [{id:args[0],authVersion:1,role:args[0]==='manager'?'tenant_admin':'researcher'}];
   if(sql.includes('wp02_request_window'))return [{count:1}];
   if(sql.includes('"issuedBy"'))return record.invitations.filter(i=>i.requestKey===args[2]);
   if(sql.includes('FOR UPDATE'))return record.invitations.filter(i=>i.id===args[0]);
   if(sql.includes('SELECT "updatedAt"'))return record.invitations.slice(-1);
   throw Error('unexpected query');
  },
  $executeRawUnsafe:async(sql,...a)=>{
   if(sql==="SET LOCAL TIME ZONE 'UTC'"){utc=true;return;}
   if(sql.includes('pg_advisory_xact_lock'))return;
   assert.ok(utc,'timestamp writes must use UTC within each transaction');
   if(sql.startsWith('INSERT INTO research_member_invitation')){
    record.invitations.push({id:a[0],email:a[4],targetRoleId:a[7],tokenHash:a[8],requestKey:a[9],requestHash:a[10],createdAt:a[11],updatedAt:a[11],expiresAt:a[12],version:1});return;
   }
   const inv=record.invitations.find(i=>i.id===a[0]);inv.version++;
   if(sql.includes('SET "deliveryStatus"'))Object.assign(inv,{deliveryStatus:a[2],updatedAt:a[5]});
   else if(sql.includes('SET "tokenHash"'))Object.assign(inv,{tokenHash:a[2],expiresAt:a[3],lastRequestKey:a[4],lastRequestHash:a[5],updatedAt:a[6]});
   else if(sql.includes('SET "revokedAt"'))Object.assign(inv,{revokedAt:a[2],updatedAt:a[2]});
   else throw Error('unexpected mutation');
  }
 };
 const service=createMemberInvitations({db:{tenantId,transaction:fn=>{utc=false;return fn(tx);}},target,secret:'synthetic',config:{mode:'smtp-registration',baseUrl:'https://hub.example.org'},allowTenantAdmin:true,readerRoleAllowed:runtimeInvitationRoleAllowed,now:()=>new Date(time),mailer:{send:async m=>{record.sent.push(m);return{status:'captured'};}}});
 return{record,ctx,input,service,advance:ms=>{time+=ms;}};
}
const recipient=(group,project)=>({studyGroupMemberships:group?[group]:[],researchProjectMemberships:project?[project]:[]});
const minimal={status:'active',roleId:'minimal'};
test('member preflight runs only after authorization and explicit consent, and permits registration or a compatible group membership',async()=>{
 for(const known of [null,recipient(),recipient(minimal)]){
  const {record,ctx,service,input}=preflight();record.recipient=known;
  await assert.rejects(service.issue({...ctx,projectId:'other'},input),{status:403});
  await assert.rejects(service.issue({...ctx,user:{...ctx.user,accountId:'viewer'}},input),{code:'WP02_INVITATION_FORBIDDEN'});
  await assert.rejects(service.issue(ctx,{...input,recipientConsent:false}),{code:'WP02_RECIPIENT_CONSENT_REQUIRED'});
  assert.equal(record.checks,0);
  await service.issue(ctx,input);assert.equal(record.sent.length,1);assert.equal(record.checks,1);
 }
});
test('existing and incompatible memberships cannot be changed by issue or resend, receipt and revocation remain available',async()=>{
 for(const member of [recipient(minimal,{status:'active'}),recipient(null,{status:'disabled'}),recipient({...minimal,status:'disabled'}),recipient({...minimal,roleId:'other'})]){
  const {record,ctx,service,input,advance}=preflight();record.recipient=member;
  await assert.rejects(service.issue(ctx,input),{code:'WP02_INVITATION_MEMBER_SCOPE',status:409});
  assert.equal(record.sent.length,0);assert.equal(record.invitations.length,0);
  record.recipient=null;
  const issued=await service.issue(ctx,input);advance(61000);record.recipient=member;
  assert.deepEqual(await service.issue(ctx,input),issued);
  await assert.rejects(service.resend(ctx,issued.id,{requestKey:'again-key',baseVersion:issued.version,recipientConsent:true}),{code:'WP02_INVITATION_MEMBER_SCOPE'});
  const revoked=await service.revoke(ctx,issued.id,{requestKey:'revoke-key',baseVersion:issued.version});
  assert.equal(revoked.status,'revoked');assert.equal(record.sent.length,1);
 }
});
test('active invitations require an explicit resend; old or revoked invitations never suppress a new issue or revive a parallel invitation',async()=>{
 const {record,ctx,service,input,advance}=preflight();
 const first=await service.issue(ctx,input);
 advance(61000);
 const other={...input,email:'case@example.org',requestKey:'send-again'};
 for(const status of ['pending','unknown','failed','captured']){
  record.invitations[0].deliveryStatus=status;
  await assert.rejects(service.issue(ctx,other),{code:'WP02_INVITATION_EXISTS',status:409});
 }
 assert.equal(record.invitations.length,1);assert.equal(record.sent.length,1);
 const resend={baseVersion:first.version,requestKey:'resend-once',recipientConsent:true};
 const next=await service.resend(ctx,first.id,resend);
 assert.deepEqual(await service.resend(ctx,first.id,resend),next);assert.equal(record.sent.length,2);
 advance(73*3600000);
 const second=await service.issue(ctx,other);
 await assert.rejects(service.resend(ctx,first.id,{...resend,baseVersion:next.version,requestKey:'resend-expired'}),{code:'WP02_INVITATION_EXISTS'});
 await service.revoke(ctx,second.id,{baseVersion:second.version,requestKey:'stop-second'});
 advance(61000);
 await service.issue(ctx,{...input,requestKey:'send-third'});assert.equal(record.sent.length,4);
});

test('invitation deadlines and cooldown use absolute elapsed time across separate transactions',async()=>{
 const {ctx,service,input,record,advance}=preflight();
 const issued=await service.issue(ctx,input);
 const start=Date.parse(issued.createdAt);
 assert.equal(Date.parse(issued.expiresAt)-start,72*3600000);
 assert.equal(Date.parse(issued.resendAfter)-start,60000);
 const retry={requestKey:'resend-timing',baseVersion:issued.version,recipientConsent:true};
 advance(59999);
 await assert.rejects(service.resend(ctx,issued.id,retry),{code:'WP02_RATE_LIMITED'});
 assert.equal(record.sent.length,1);
 advance(1);
 const next=await service.resend(ctx,issued.id,retry);
 assert.equal(Date.parse(next.expiresAt)-start,72*3600000+60000);
 assert.equal(Date.parse(next.resendAfter)-start,120000);
 assert.equal(record.sent.length,2);
});
