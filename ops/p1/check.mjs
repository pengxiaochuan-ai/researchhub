import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs';
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs';
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs';
import {setContext} from './server/research-studies/repository.mjs';
import {createAdmissionService,assertApprovedInTransaction} from './server/admission/service.mjs';
import {withoutPlatformOperators} from './server/platform/operator-scope.mjs';
const need=(v,k)=>{if(!v)throw Error('P1_'+k)};
const mode=__MODE__,schemas=__SCHEMAS__;
const tenantId='rh-kb-local-b0e2af9d-tenant',studyGroupId='rh-kb-local-b0e2af9d-group',researchProjectId='cmxskdwp80007qd07v7hdnoyl';
const accountId='602c0cc5-dac7-4a99-a464-34d4f83d295e',roleId=accountId+'-role',agentId=tenantId+'-kb-research';
const group={tenantId,studyGroupId},scope={...group,researchProjectId},adminId='rh-kb-local-b0e2af9d-admin';
const subjectId='cmy2n8wyq000tqk07nsh2d38x',visits=['cmy2n9ht00013qk07ifoxq5bs','cmy2n9ht40016qk072ud8gdq0'];
let prisma,step='identity';
try{
 const cfg=readResearchRuntimeConfig(process.env),{identity:i}=cfg;
 need(i.database==='researchhub'&&i.tenantId===tenantId&&i.markerDigest==='cb387f97078c6af304807b132a00d2400d7f10e6d2c39e050616e455542de523'&&
  i.directRole==='researchhub_demo_owner'&&i.appRole==='researchhub_demo_app'&&i.deploymentId==='researchhub-demo-20261119','IDENTITY');
 need(process.env.HUB_MANAGED_SCHEMAS===schemas.join(',')&&process.env.HUB_SCHEMA_FINGERPRINT==='fdfa57d3e7c1fcb0fb33f23e784c5637','FINGERPRINT');
 const {load,require}=runtimeDependencies(cfg.core);
 prisma=new(load('prisma/prisma.service','PrismaService'))();
 const env=bindRuntimeTransactions({prisma,expected:i});
 const result=await withDeploymentTransaction(env,'direct',async tx=>{
  const lock=load('common/worker-publication','lockAuthorizationMutation');
  if(mode!=='check'){
   await lock(tx,tenantId,{includeOfficial:true});
   await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtextextended($1,0))','aisci-account-create:'+tenantId);
  }
  step='admin';
  const admin=await tx.account.findFirstOrThrow({where:{id:adminId,tenantId,status:'active',role:'tenant_admin',isTenantAdmin:true},select:{authVersion:true}});
  const actor={tenantId,accountId:adminId,authVersion:admin.authVersion};
  await setContext(tx,actor,studyGroupId,researchProjectId);
  await assertApprovedInTransaction(tx,actor);
  step='seat';
  const seats=(await tx.tenant.findFirstOrThrow({where:{id:tenantId,status:'active'},select:{quotaSeats:true}})).quotaSeats;
  const used=await tx.account.count({where:{tenantId,...withoutPlatformOperators}});
  const account=await tx.account.findFirst({where:{tenantId,id:accountId},select:{id:true,username:true,displayName:true,authVersion:true,status:true,isTenantAdmin:true,role:true,emailNormalized:true,emailVerifiedAt:true}});
  if(account)need(account.id===accountId&&!account.isTenantAdmin&&account.role==='researcher','SUBJECT');
  const ownerCount=await tx.researchProjectMembership.count({where:{...group,accountId:'rh-kb-local-b0e2af9d-owner',status:'active'}});
  const perms=async()=>({
   groups:await tx.studyGroupMembership.count({where:{tenantId,accountId,status:'active'}}),
   projects:await tx.researchProjectMembership.count({where:{tenantId,accountId,status:'active'}}),
   agents:await tx.agentAccess.count({where:{tenantId,accountId,enabled:true}})
  });
  const base={seats,used,ownerCount,existing:account?.status??'none'};
  if(mode!=='close'){
   step='scope';
   const project=await tx.researchProject.findFirst({where:{...group,id:researchProjectId,status:'active',studyGroup:{status:'active'}},select:{name:true}});
   need(project?.name==='生产合成验收1218 · A 舌象语音脑电双访视流程','PROJECT');
   const rows=await tx.subjectVisit.findMany({where:{...scope,subjectId,id:{in:visits},protocolVersionId:'cmxsl7ckp005yqd07c5hy5uhs'},select:{windowStart:true,windowEnd:true,status:true}});
   base.window=rows.length===2&&rows.every(x=>x.windowStart<=new Date()&&x.windowEnd>=new Date());base.planned=rows.filter(x=>x.status==='planned').length;
   base.agent=!!await tx.agent.findFirst({where:{tenantId,id:agentId},select:{id:true}});
  }
  if(mode==='check')return {...base,...await perms()};
  const id='rh-p1-1225-39c934',key='rh_synthetic_39c934';
  const gm={...group,accountId},pm={...scope,accountId},ag={tenantId,agentId,accountId,scopeKey:accountId};
  const audit=async action=>tx.auditLog.create({data:{...scope,accountId:adminId,action:'study.p1.'+action,target:accountId,meta:{reason:'授权合成原件双访视核验',scope:'A',roleId,caseRef:id,agentId}}});
  need(account&&accountId!==adminId&&account.id===accountId&&account.role==='researcher'&&!account.isTenantAdmin,'ISOLATION');
  const allInactive=async()=>Object.values(await perms()).every(x=>x===0);
  if(mode==='grant'){
   step='approved';
   need(account.status==='active'&&account.emailVerifiedAt&&account.emailNormalized===account.username,'REGISTRATION');
   const decision=await tx.$queryRawUnsafe("SELECT a.id FROM rh_admission.application a JOIN rh_admission.event e ON e.application_id=a.id AND e.tenant_id=a.tenant_id AND e.revision=a.revision WHERE a.tenant_id=$1 AND a.account_id=$2 AND e.actor_id=$3 AND a.id=$4 AND a.status='approved' AND a.source='registration_review' AND a.hub_key='lingshu-xinyu' AND e.action='approve' AND a.material->'registration'->>'email'=$5",tenantId,accountId,adminId,'7d13e73a-324b-401f-b21e-44c309512a7a',account.emailNormalized);
   need(decision.length===1,'ADMISSION');
   need(used<=seats&&base.window&&base.planned===2&&base.agent&&ownerCount===22&&await allInactive(),'PRECONDITION');
   const role=await tx.permissionRole.create({data:{id:roleId,tenantId,key,name:'合成原件核验 39c934',dataScope:'project',
    menuPermissions:['workbench','subjects','data','knowledge'],buttonPermissions:['study.execute','form.fill','data.upload','data.analyze','knowledge.edit','chat.use']}});
   await tx.studyGroupMembership.create({data:{...gm,roleId:role.id,isDefault:true}});
   await tx.researchProjectMembership.create({data:{...pm,roleKey:'researcher',isDefault:true}});
   await tx.agentAccess.create({data:ag});
   const after=await perms();need(Object.values(after).every(x=>x===1),'LIMIT');
   await audit('grant');
   return {...base,...after,approved:true};
  }
  if(mode==='close'){
   step='revoke';
   const role=await tx.permissionRole.findFirst({where:{id:roleId,tenantId,key,builtin:false}});
   if(!role){need(await allInactive(),'UNKNOWN_ROLE');return {...base,...await perms()}}
   need(await tx.studyGroupMembership.count({where:{roleId}})===1&&await tx.studyGroupMembership.count({where:{...gm,roleId}})===1,'SHARED_ROLE');
   await tx.agentAccess.updateMany({where:{...ag,enabled:true},data:{enabled:false}});
   await tx.researchProjectMembership.updateMany({where:{...pm,roleKey:'researcher',status:'active'},data:{status:'disabled',isDefault:false}});
   await tx.studyGroupMembership.updateMany({where:{...gm,roleId,status:'active'},data:{status:'disabled',isDefault:false}});
   await tx.permissionRole.updateMany({where:{id:roleId,tenantId,key},data:{status:'disabled'}});
   need(await allInactive(),'REMAINING');if(role.status==='active')await audit('revoke');
   return {...base,...await perms(),revoked:true};
  }
  throw Error('P1_MODE');
 },{readOnly:mode==='check'});
 console.log(JSON.stringify({status:'p1-ok',mode,...result}));
}catch(e){
 const code=/^P1_[A-Z_]+$/.test(e.message)?e.message:/^P\d{4}$/.test(e.code)?e.code:'P1_CHECK_FAILED';
 console.log(JSON.stringify({status:'stop',step,code}));process.exitCode=1;
}finally{if(prisma)await Promise.allSettled([prisma.app.$disconnect(),prisma.elevated.$disconnect()]);}
