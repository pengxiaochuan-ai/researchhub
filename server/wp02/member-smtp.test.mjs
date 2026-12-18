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
  account:{findFirst:async({where})=>({id:where.id,role:where.id==='admin'?'tenant_admin':'researcher',isTenantAdmin:where.id==='admin'})},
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
