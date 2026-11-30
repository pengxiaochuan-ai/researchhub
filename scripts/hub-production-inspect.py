#!/usr/bin/env python3
"""Bounded, read-only incident metadata through the existing Hub API container."""
import json
import re
import subprocess

NODE = r'''
import{readResearchRuntimeConfig}from'./server/research-runtime/config.mjs';
import{runtimeDependencies}from'./server/research-runtime/dependencies.mjs';
import{bindRuntimeTransactions,withDeploymentTransaction}from'./server/database/transactions.mjs';
import{catalogFingerprintSql}from'./deploy/migration-plan.mjs';
const config=readResearchRuntimeConfig(process.env);let prisma;
try{
 if(config.identity.database!=='researchhub'||config.identity.tenantId!=='rh-kb-local-b0e2af9d-tenant'||config.identity.markerDigest!=='cb387f97078c6af304807b132a00d2400d7f10e6d2c39e050616e455542de523')throw Error('TARGET');
 const{load}=runtimeDependencies(config.core);prisma=new(load('prisma/prisma.service','PrismaService'))();await prisma.app.$connect();await prisma.elevated.$connect();const env=bindRuntimeTransactions({prisma,expected:config.identity});
 const schemas=process.env.HUB_MANAGED_SCHEMAS.split(',');
 const value=await withDeploymentTransaction(env,'direct',async tx=>{
 await tx.$executeRawUnsafe('SET LOCAL search_path=pg_catalog');
 const roles=await tx.$queryRaw`SELECT rolname,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname IN('researchhub_demo_owner','researchhub_demo_app') ORDER BY rolname`;
 const objects=await tx.$queryRaw`SELECT to_regnamespace('rh_hub_discovery') IS NOT NULL AS discovery_exists,to_regclass('rh_research.project_intent') IS NOT NULL AS intent_exists,to_regclass('rh_research.study_binding') IS NOT NULL AS binding_exists,to_regclass('rh_admission.application') IS NOT NULL AS admission_exists`;
 const origin=await tx.$queryRaw`SELECT column_name,data_type FROM information_schema.columns WHERE table_schema='rh_research' AND table_name='project_intent' AND column_name='opportunity_origin'`;
 const [fingerprint]=await tx.$queryRawUnsafe('SELECT ('+catalogFingerprintSql(schemas)+') AS fingerprint');
 const hubs=await tx.$queryRaw`SELECT hub_key,status FROM rh_hub.hub WHERE tenant_id=${config.identity.tenantId}`;
 const admins=await tx.$queryRaw`SELECT a.id,a.role,a."isTenantAdmin",a.status,d.status AS admission FROM public.account a LEFT JOIN rh_admission.application d ON d.account_id=a.id AND d.tenant_id=a."tenantId" AND d.hub_key='lingshu-xinyu' WHERE a."tenantId"=${config.identity.tenantId} AND a.id IN('rh-kb-local-b0e2af9d-admin','rh-kb-local-b0e2af9d-owner') ORDER BY a.id`;
 const jobs={};for(const table of['knowledge_import_task','processing_task','research_agent_run','research_artifact_export_job','knowledge_chat_job','research_method_run'])jobs[table]=await tx.$queryRawUnsafe('SELECT status,count(*)::int AS count FROM public.'+table+' GROUP BY status');
 const [intentCount]=await tx.$queryRaw`SELECT count(*)::int AS count FROM rh_research.project_intent`;
 return{roles,objects:objects[0],originColumn:origin,fingerprint:fingerprint.fingerprint,managedSchemas:schemas,configuredFingerprint:process.env.HUB_SCHEMA_FINGERPRINT,hubs,admins,jobs,intentCount:intentCount.count};
 },{readOnly:true});
 console.log(JSON.stringify({status:'hub-production-inspected',databaseWrites:0,modelCalls:0,workersStarted:0,identity:{database:config.identity.database,appRole:config.identity.appRole,directRole:config.identity.directRole,markerDigest:config.identity.markerDigest},metadata:value}));
}catch(e){console.log(JSON.stringify({status:'stopped',code:'DISCOVERY_PRODUCTION_INSPECTION_FAILED'}));process.exitCode=1;}finally{await prisma?.app?.$disconnect();await prisma?.elevated?.$disconnect();}

'''


def run(args, stdin=None):
    result = subprocess.run(args, input=stdin, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, universal_newlines=True, timeout=100)
    if result.returncode:
        # Never echo stderr: database libraries may include connection details.
        raise ValueError('INSPECT_COMMAND_FAILED')
    return result.stdout.strip()


def legacy_key_presence():
    # Read only this already-authorized model field; do not source shell config.
    try:
        with open('/srv/aisci/ops/.env.prod', encoding='utf-8') as file:
            matches = [line.partition('=')[2].strip().strip('"\'') for line in file
                       if re.match(r'^(?:export\s+)?DEEPSEEK_API_KEY\s*=', line)]
        return len(matches) == 1 and bool(matches[0])
    except (IOError, OSError):
        return False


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
    import pathlib,hashlib
    ops=pathlib.Path('/srv/researchhub/ops')
    pair=json.loads((ops/'paired-current.json').read_text())
    value['pair']=pair
    value['envFileSha256']=hashlib.sha256((ops/'.env.prod').read_bytes()).hexdigest()
    value['diskFree']=__import__('shutil').disk_usage(str(ops)).free
    value['containerIdentitiesUnchanged'] = True
    print(json.dumps(value, sort_keys=True))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        code = str(error) if re.match(r'^INSPECT_[A-Z_]+$', str(error)) else 'INSPECT_FAILED'
        print(json.dumps({'status': 'stopped', 'code': code, 'automaticRetry': False}))
        raise SystemExit(1)
