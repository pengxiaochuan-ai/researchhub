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
import{inflateSync}from'node:zlib';import{createHash}from'node:crypto';
const sql=inflateSync(Buffer.from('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','base64')).toString(),sqlSha='76d43d4e2401d65e0e6d09f19f6fcc269b1945865ef61cb375447d28a1bda6c8',before='895dadbcc49134d4fde59ddaacedf242',expectedAfter='@@AFTER@@',mode=process.env.DISCOVERY_ORIGIN_MODE??'predict';
let prisma,result;const rollback=Error('DISCOVERY_PREDICTION_ROLLBACK');
try{
 if(!['predict','apply'].includes(mode)||createHash('sha256').update(sql).digest('hex')!==sqlSha)throw Error('SOURCE');
 const config=readResearchRuntimeConfig(process.env);if(config.identity.database!=='researchhub'||config.identity.tenantId!=='rh-kb-local-b0e2af9d-tenant'||config.identity.appRole!=='researchhub_demo_app'||config.identity.directRole!=='researchhub_demo_owner'||config.identity.markerDigest!=='cb387f97078c6af304807b132a00d2400d7f10e6d2c39e050616e455542de523')throw Error('TARGET');
 const{load}=runtimeDependencies(config.core);prisma=new(load('prisma/prisma.service','PrismaService'))();await prisma.app.$connect();await prisma.elevated.$connect();const env=bindRuntimeTransactions({prisma,expected:config.identity}),schemas=process.env.HUB_MANAGED_SCHEMAS.split(','),afterSchemas=[...schemas,'rh_hub_discovery'];if(schemas.includes('rh_hub_discovery'))throw Error('ALREADY_INSTALLED');
 try{await withDeploymentTransaction(env,'direct',async tx=>{
  await tx.$executeRawUnsafe('SET LOCAL search_path=pg_catalog');await tx.$executeRawUnsafe("SET LOCAL lock_timeout='2s'");
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('researchhub-deployment-migrations',0))`;
  const [state]=await tx.$queryRawUnsafe('SELECT ('+catalogFingerprintSql(schemas)+') AS fingerprint');if(state.fingerprint!==before)throw Error('BASELINE');
  const [objects]=await tx.$queryRaw`SELECT to_regnamespace('rh_hub_discovery') IS NOT NULL AS discovery_exists,EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='rh_research' AND table_name='project_intent' AND column_name='opportunity_origin') AS origin_exists,to_regprocedure('rh_research.keep_opportunity_origin()') IS NOT NULL AS trigger_exists`;if(Object.values(objects).some(Boolean))throw Error('ALREADY_INSTALLED');
  const roles=await tx.$queryRaw`SELECT rolname,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname IN('researchhub_demo_owner','researchhub_demo_app') ORDER BY rolname`;if(roles.length!==2||roles.some(r=>r.rolsuper||r.rolcreatedb||r.rolcreaterole||r.rolbypassrls!==(r.rolname==='researchhub_demo_owner')))throw Error('ROLES');
  const [prior]=await tx.$queryRaw`SELECT count(*)::int AS count FROM rh_research.project_intent`;
  for(const statement of sql.split('-- statement'))if(statement.split('\n').some(line=>line.trim()&&!line.trim().startsWith('--')))await tx.$executeRawUnsafe(statement);
  const [after]=await tx.$queryRawUnsafe('SELECT ('+catalogFingerprintSql(afterSchemas)+') AS fingerprint');if(mode==='apply'&&after.fingerprint!==expectedAfter)throw Error('AFTER_FINGERPRINT');
  const tables=await tx.$queryRaw`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) AS owner,has_table_privilege('researchhub_demo_app',c.oid,'SELECT') AS app_select,has_table_privilege('researchhub_demo_app',c.oid,'DELETE') AS app_delete FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rh_hub_discovery' AND c.relkind='r' ORDER BY c.relname`;if(tables.length!==3||tables.some(t=>!t.relrowsecurity||!t.relforcerowsecurity||t.owner!=='researchhub_demo_owner'||!t.app_select||t.app_delete))throw Error('TABLE_ACL');
  const functions=await tx.$queryRaw`SELECT n.nspname,p.proname,p.prosecdef,p.proconfig,pg_get_userbyid(p.proowner) AS owner,has_function_privilege('researchhub_demo_app',p.oid,'EXECUTE') AS app_execute,EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='rh_hub_discovery' AND p.proname='study_visible') OR(n.nspname='rh_research' AND p.proname='keep_opportunity_origin')`;if(functions.length!==2||functions.some(f=>f.owner!=='researchhub_demo_owner'||f.public_execute||f.prosecdef!==(f.proname==='study_visible')||f.app_execute!==(f.proname==='study_visible')))throw Error('FUNCTION_ACL');
  let rejected=0;for(const [i,auth]of[undefined,null,{}, {confirmed:null},{confirmed:false},{confirmed:'true'}].entries()){
   await tx.$executeRawUnsafe('SAVEPOINT invalid_publication');let code;
   try{await tx.$executeRawUnsafe("INSERT INTO rh_hub_discovery.entry(tenant_id,hub_key,kind,id,version,publication_status,payload,authorization_ref,updated_at) VALUES($1,'lingshu-xinyu','opportunities',$2,1,'published',$3::jsonb,$4::jsonb,now())",config.identity.tenantId,'SYNTHETIC-migration-check-'+i,JSON.stringify({evidence:[{}]}),auth===undefined?null:JSON.stringify(auth));}catch(e){code=e.meta?.code;}
   await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT invalid_publication');await tx.$executeRawUnsafe('RELEASE SAVEPOINT invalid_publication');if(code!=='23514')throw Error('PUBLICATION_CHECK');rejected++;
  }
  const [count]=await tx.$queryRaw`SELECT count(*)::int AS count,count(opportunity_origin)::int AS origins FROM rh_research.project_intent`;if(count.count!==prior.count||count.origins!==0)throw Error('DATA_CHANGED');
  result={status:mode==='predict'?'discovery-origin-predicted':'discovery-origin-migrated',sqlSha256:sqlSha,beforeFingerprint:before,afterFingerprint:after.fingerprint,managedSchemasBefore:schemas,managedSchemasAfter:afterSchemas,priorIntentRows:prior.count,afterIntentRows:count.count,originRows:count.origins,tables,functions,invalidPublicationChecks:rejected,dataUpdates:0};if(mode==='predict')throw rollback;
 });}catch(e){if(e!==rollback)throw e;}
 result.databaseCommitted=mode==='apply';console.log(JSON.stringify(result));
}catch(e){console.log(JSON.stringify({status:'stopped',code:'DISCOVERY_MIGRATION_FAILED',reason:/^[A-Z_]{1,40}$/.test(e.message??'')?e.message:'QUERY_OR_GUARD_FAILURE',mode}));process.exitCode=1;}finally{await prisma?.app?.$disconnect();await prisma?.elevated?.$disconnect();}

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
    if value.get('status') != 'discovery-origin-predicted':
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
