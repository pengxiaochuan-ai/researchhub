#!/usr/bin/env python3
"""Bounded, read-only incident metadata through the existing Hub API container."""
import json
import re
import subprocess

NODE = r'''

import{readResearchRuntimeConfig}from'./server/research-runtime/config.mjs';
import{runtimeDependencies}from'./server/research-runtime/dependencies.mjs';
import{bindRuntimeTransactions,withDeploymentTransaction}from'./server/database/transactions.mjs';
import{storageSettings,createRuntimeStorage}from'./server/research-runtime/storage.mjs';
import{createRuntimeArticle}from'./server/research-runtime/article-runtime.mjs';
import{createPmcObjectReader}from'./server/research-runtime/pmc-storage.mjs';
import{loadArticleEvidence}from'./server/hub-sources/article-evidence.mjs';
const config=readResearchRuntimeConfig(process.env),tenant='rh-kb-local-b0e2af9d-tenant';let prisma;
try{
 if(config.identity.database!=='researchhub'||config.identity.tenantId!==tenant)throw Error('INSPECT_TARGET_REJECTED');
 const{load,require}=runtimeDependencies(config.core);prisma=new(load('prisma/prisma.service','PrismaService'))();await prisma.app.$connect();await prisma.elevated.$connect();const env=bindRuntimeTransactions({prisma,expected:config.identity});

async function assertJobSchemaReady(prisma,scope){
 for(const tenant of scope.allowedTenantIds){
  const [row]=await prisma.withTenantTransaction(tenant,undefined,undefined,tx=>tx.$queryRaw`
   SELECT c.relrowsecurity AND c.relforcerowsecurity
     AND p.prosecdef AND 'search_path=pg_catalog'=ANY(p.proconfig)
     AND NOT(r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolinherit)
     AND NOT pg_has_role(current_user,r.oid,'MEMBER')
     AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)
     -- PG16 createrole_self_grant='set' leaves separate ADMIN and SET
     -- grants to the creator. Never allow inheritance or an app member.
     AND NOT EXISTS(
       SELECT 1 FROM pg_auth_members m JOIN pg_roles a ON a.oid=m.member
       WHERE m.roleid=r.oid AND NOT (
         a.rolcreaterole AND NOT a.rolsuper AND NOT m.inherit_option
         AND (m.admin_option <> m.set_option)
       )
     )
     AND (SELECT count(DISTINCT member) FROM pg_auth_members WHERE roleid=r.oid)<=1
     AND has_function_privilege(current_user,p.oid,'EXECUTE')
     AND has_table_privilege(current_user,c.oid,'SELECT')
     AND has_table_privilege(current_user,c.oid,'INSERT')
     AND has_table_privilege(current_user,c.oid,'UPDATE') AS ready
   FROM pg_class c, pg_proc p JOIN pg_roles r ON r.oid=p.proowner
   WHERE c.oid=to_regclass('rh_analysis.execution_job')
     AND p.oid=to_regprocedure('rh_analysis.discover_execution_jobs(text,text,integer)')`);
  if(row?.ready!==true)throw Error('ANALYSIS_JOB_SCHEMA_NOT_PREPARED');
 }
}

const result={status:'hub-production-inspected'};
try{await assertJobSchemaReady(prisma,config.scope);result.jobs=true}catch(e){result.jobs=false;result.error=e.message==='ANALYSIS_JOB_SCHEMA_NOT_PREPARED'?'policy':'sql'}
result.discovery=await prisma.withTenantTransaction(tenant,undefined,undefined,async tx=>{await tx.$executeRawUnsafe("SELECT set_config('app.analysis_deployment_id',$1,true)",config.scope.deploymentId);return (await tx.$queryRawUnsafe("SELECT count(*)::int AS n FROM rh_analysis.discover_execution_jobs($1,$2,20)",tenant,config.scope.deploymentId))[0].n;});
console.log(JSON.stringify(result));
}catch(e){console.log(JSON.stringify({status:'stopped',code:'INSPECT_ARTICLE_FAILED'}));process.exitCode=1;}finally{await prisma?.app?.$disconnect();await prisma?.elevated?.$disconnect();}

'''


def run(args, stdin=None):
    result = subprocess.run(args, input=stdin, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, universal_newlines=True, timeout=100)
    if result.returncode:
        # Never echo stderr: database libraries may include connection details.
        raise ValueError('INSPECT_COMMAND_FAILED')
    return result.stdout.strip()


def main():
    ids = run(['docker', 'ps', '-q', '--filter', 'label=com.docker.compose.project=researchhub-backend',
               '--filter', 'label=com.docker.compose.service=researchhub-api']).splitlines()
    if len(ids) != 1 or not re.match(r'^[a-f0-9]{12,64}$', ids[0]):
        raise ValueError('INSPECT_HUB_CONTAINER_REQUIRED')
    before = run(['docker', 'ps', '--format', '{{.ID}} {{.Image}} {{.Status}}'])
    raw = run(['docker', 'exec', '-i', ids[0], 'node', '--input-type=module', '-'], NODE)
    value = json.loads(raw.splitlines()[-1])
    if value.get('status') != 'hub-production-inspected':
        raise ValueError('INSPECT_DATABASE_READ_FAILED')
    # Only identity/image/state, not uptime text, are relevant for a read-only probe.
    after_ids = run(['docker', 'ps', '--format', '{{.ID}} {{.Image}}'])
    if [' '.join(line.split()[:2]) for line in before.splitlines()] != after_ids.splitlines():
        raise ValueError('INSPECT_CONTAINER_IDENTITY_CHANGED')

    value['containerIdentitiesUnchanged'] = True
    print(json.dumps(value, sort_keys=True))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        code = str(error) if re.match(r'^INSPECT_[A-Z_]+$', str(error)) else 'INSPECT_FAILED'
        print(json.dumps({'status': 'stopped', 'code': code, 'automaticRetry': False}))
        raise SystemExit(1)
