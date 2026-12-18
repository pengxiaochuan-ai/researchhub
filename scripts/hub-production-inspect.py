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
     AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid)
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

const result={status:'hub-production-inspected'},study='rh-study-05037b13-f967-41a0-90a5-f8cbe8bda23f';
try{await assertJobSchemaReady(prisma,config.scope);result.jobs=true}catch{result.jobs=false}
await withDeploymentTransaction(env,'direct',async tx=>{
 result.scope=await tx.$queryRawUnsafe(`WITH s AS (SELECT b.tenant_id t,b.study_group_id g,b.execution_project_id p,i.owner_id u FROM rh_research.study_binding b JOIN rh_research.project_intent i ON i.tenant_id=b.tenant_id AND i.id=b.project_intent_id WHERE b.id=$1 AND b.tenant_id=$2) SELECT a.key,(SELECT count(*)::int FROM public.session x WHERE x."agentId"=a.id AND x."studyGroupId"=s.g AND x."accountId"=s.u AND x."deletedAt" IS NULL) AS owner_group_sessions,(SELECT count(*)::int FROM public.session x WHERE x."agentId"=a.id AND x."researchProjectId"=s.p AND x."deletedAt" IS NULL) AS study_sessions,(SELECT jsonb_agg(jsonb_build_object('enabled',z.enabled,'owner',z."accountId"=s.u,'admin',u."isTenantAdmin",'version',k.version,'ready',k.backend->>'runtime_state')) FROM public.skill_assignment z JOIN public.skill k ON k.id=z."skillId" LEFT JOIN public.account u ON u.id=z."accountId" WHERE z."agentId"=a.id AND k.key='descriptive-statistics') AS grants,(SELECT jsonb_agg(jsonb_build_object('enabled',z.enabled,'owner',z."accountId"=s.u,'global',z."scopeKey"='*')) FROM public.agent_access z WHERE z."agentId"=a.id AND (z."scopeKey"='*' OR z."accountId"=s.u)) AS access FROM s JOIN public.agent a ON a."tenantId"=s.t WHERE a.type='research' AND a.status='active'`,study,tenant);
 result.s=await tx.$queryRawUnsafe(`SELECT version,backend->>'runtime_state' ready,backend->>'operatorVersion' op, backend->>'executorKey' executor,rules->>'llm_forbidden' noai from public.skill where key='descriptive-statistics' and status='published'`);
 },{readOnly:true});console.log(JSON.stringify(result));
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
