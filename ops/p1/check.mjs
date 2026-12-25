// Runs only in the existing Hub container. No SQL or binding supplied by a caller.
import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs';
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs';
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs';
import {catalogFingerprintSql} from './deploy/migration-plan.mjs';
import {setContext} from './server/research-studies/repository.mjs';
import {createHash} from 'node:crypto';
const requireThat=(v,k)=>{if(!v)throw Error('P1_'+k)};
const before='2a73c8d96a158b363608d6c099c8223b';
const mode=__MODE__,target=__TARGET__,source=__DDL__,schemas=__SCHEMAS__;
const tenant='rh-kb-local-b0e2af9d-tenant',group='rh-kb-local-b0e2af9d-group',project='cmxskdwp80007qd07v7hdnoyl';
let prisma;
try{
 const cfg=readResearchRuntimeConfig(process.env),{identity:i}=cfg;
 requireThat(i.database==='researchhub'&&i.tenantId===tenant&&i.markerDigest==='cb387f97078c6af304807b132a00d2400d7f10e6d2c39e050616e455542de523'&&
  i.directRole==='researchhub_demo_owner'&&i.appRole==='researchhub_demo_app'&&i.deploymentId==='researchhub-demo-20261119','IDENTITY');
 requireThat(process.env.HUB_MANAGED_SCHEMAS===schemas.join(','),'NAMESPACES');
 requireThat(['check','predict','apply'].includes(mode)&&process.env.HUB_SCHEMA_FINGERPRINT===before,'MODE');
 const ddl=source.replaceAll('aisci_app',i.appRole);
 requireThat(createHash('sha256').update(ddl).digest('hex')==='0f996cee4ed5e24b5cd73bae8f7ee7df5bea8e9a9630ca762a43c0d0af66e816','DIGEST');
 const statements=ddl.split('-- statement-break').map(x=>x.trim());requireThat(statements.length===6,'COUNT');
 const {load}=runtimeDependencies(cfg.core);
 prisma=new(load('prisma/prisma.service','PrismaService'))();
 const env=bindRuntimeTransactions({prisma,expected:i});
 const researcher=await withDeploymentTransaction(env,'app',async tx=>{
  const user='rh-kb-local-b0e2af9d-owner';
  const account=await tx.account.findFirst({where:{id:user,tenantId:tenant,status:'active'},select:{authVersion:true}});
  requireThat(account,'ACCOUNT');
  await setContext(tx,{tenantId:tenant,accountId:user,authVersion:account.authVersion},group,project);
  const role=(await tx.studyGroupMembership.findFirst({where:{tenantId:tenant,studyGroupId:group,accountId:user,status:'active'},include:{role:true}}))?.role;
  const projects=await tx.researchProjectMembership.count({where:{tenantId:tenant,studyGroupId:group,accountId:user,status:'active'}});
  const member=await tx.researchProjectMembership.findFirst({where:{tenantId:tenant,studyGroupId:group,accountId:user,researchProjectId:project,status:'active'}});
  if(!role||!member)return {projects,activeRole:role?.status==='active',membership:!!member};
  const active=await tx.studyGroupMembership.count({where:{tenantId:tenant,roleId:role.id,status:'active'}});
  return {projects,active,projectRole:member.roleKey,menus:role.menuPermissions,buttons:role.buttonPermissions};
 },{readOnly:true});
 const result=await withDeploymentTransaction(env,'direct',async tx=>{
  const sql=s=>tx.$executeRawUnsafe(s),one=async s=>(await tx.$queryRawUnsafe(s))[0];
  const fingerprint=async()=>(await one('SELECT ('+catalogFingerprintSql(schemas)+') AS fp')).fp;
  await sql("SET LOCAL lock_timeout='2s'");
  await sql('SET LOCAL search_path=pg_catalog');
  const state=async()=>one("SELECT to_regclass('rh_analysis.feature_event') IS NULL AS absent, (SELECT pg_get_userbyid(nspowner)=current_user FROM pg_namespace WHERE nspname='rh_analysis') AS owns");
  if(mode!=='check')await sql("SELECT pg_advisory_xact_lock(hashtextextended('researchhub-deployment-migrations',0))");
  const initial=await state();
  requireThat(initial.absent&&initial.owns&&await fingerprint()===before,'BASELINE');
  if(mode==='check')return {before};
  await sql('SAVEPOINT p1_trial');
  for(const s of statements)await sql(s);
  const checks=await one(`SELECT relrowsecurity AND relforcerowsecurity AND relowner=current_user::regrole AND
    has_table_privilege('researchhub_demo_app',oid,'SELECT') AND has_table_privilege('researchhub_demo_app',oid,'INSERT')
    AND NOT has_table_privilege('researchhub_demo_app',oid,'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    AND NOT EXISTS(SELECT 1 FROM aclexplode(relacl) WHERE grantee=0)
    AND (SELECT count(*)=1 AND bool_and(polname='feature_scope' AND polqual IS NOT NULL AND polwithcheck IS NOT NULL) FROM pg_policy WHERE polrelid='rh_analysis.feature_event'::regclass)
    AS ok FROM pg_class WHERE oid='rh_analysis.feature_event'::regclass`);
  requireThat(checks?.ok,'ISOLATION');
  const after=await fingerprint();requireThat(/^[0-9a-f]{32}$/.test(after)&&after!==before,'AFTER');
  if(mode==='predict'){
   await sql('ROLLBACK TO SAVEPOINT p1_trial');
   requireThat((await state()).absent&&await fingerprint()===before,'ROLLBACK');
  }else requireThat(target===after,'DRIFT');
  return {before,after,isolated:true,rolledBack:mode==='predict'};
 },{readOnly:mode==='check'});
 console.log(JSON.stringify({status:'p1-ok',mode,researcher,...result}));
}catch(e){
 const code=/^P1_[A-Z_]+$/.test(e.message)?e.message:/^P\d{4}$/.test(e.code)?e.code:'P1_CHECK_FAILED';
 console.log(JSON.stringify({status:'stop',code}));process.exitCode=1;
}finally{if(prisma)await Promise.allSettled([prisma.app.$disconnect(),prisma.elevated.$disconnect()]);}
