import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadFixtureInput} from '../../../app/server/scripts/wp01/local-config.mjs';
import {withFixtureTransaction} from '../../../app/server/scripts/wp01/fixture-guard.mjs';
import {authorizeBusinessAssetStudy} from './business-access.mjs';
const {env}=loadFixtureInput('../.superpowers/sdd/implementation-plan/wp01-full-baseline-target.json');
const {ids}=JSON.parse(readFileSync('../.tmp/researchhub-knowledge-local/runtime.json','utf8'));
test('A01 locked caller retains transaction-local RLS scope and cross-tenant rejection',async()=>{
 const rollback=new Error('ROLLBACK');
 await assert.rejects(withFixtureTransaction(env,'app',async tx=>{
  await tx.$executeRawUnsafe("SELECT set_config('app.tenant_id',$1,true)",ids.tenant);
  const account=await tx.account.findUnique({where:{id:ids.admin}});
  const user={tenantId:ids.tenant,accountId:account.id,role:account.role,authVersion:account.authVersion};
  await tx.$executeRawUnsafe("SELECT set_config('app.study_group_id',$1,true),set_config('app.research_project_id',$2,true)",ids.group,ids.project);
  const project=await tx.researchProject.findFirst({where:{tenantId:ids.tenant,status:'active',studyGroup:{status:'active'}}});
  assert.ok(project);
  const scope={tenantId:ids.tenant,studyGroupId:project.studyGroupId,researchProjectId:project.id};
  await authorizeBusinessAssetStudy({tx,user,scope,permission:'artifact.read'});
  const [row]=await tx.$queryRawUnsafe("SELECT current_setting('app.tenant_id') t,current_setting('app.study_group_id') g,current_setting('app.research_project_id') p,current_setting('app.account_id') a,current_setting('app.auth_version') v");
  assert.deepEqual(row,{t:ids.tenant,g:scope.studyGroupId,p:project.id,a:account.id,v:String(account.authVersion)});
  await assert.rejects(authorizeBusinessAssetStudy({tx,user,scope:{...scope,tenantId:'other'},permission:'artifact.read'}));
  throw rollback;
 }),e=>e===rollback);
});
