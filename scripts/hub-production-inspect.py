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

const {catalogFingerprintSql}=await import('./deploy/migration-plan.mjs');
const result={status:'hub-production-inspected'};
await withDeploymentTransaction(env,'direct',async tx=>{
 const agents=await tx.agent.findMany({where:{tenantId:tenant,type:'research',status:'active'},select:{id:true}});
 const aa=await tx.skillAssignment.findMany({where:{agentId:{in:agents.map(a=>a.id)},scopeKey:'*',skill:{status:'published',key:'descriptive-statistics'}},select:{enabled:true,skill:{select:{version:true,backend:true,rules:true}}}});
 result.agents=agents.length;result.grants=aa.map(({enabled,skill:{version,backend:b,rules:r}})=>({enabled,version,ready:b?.lib==='research-methods-worker'&&b?.executorKey==='descriptive-statistics'&&b?.call==='descriptive-statistics'&&b?.operatorVersion==='descriptive-v1'&&b?.runtime_state==='ready'&&r?.llm_forbidden===true}));
 result.skills=await tx.skill.count({where:{key:'descriptive-statistics',status:'published'}});
 result.jobs=await tx.$queryRawUnsafe("select proname,has_function_privilege('researchhub_demo_app',oid,'EXECUTE') exec from pg_proc where pronamespace='rh_analysis'::regnamespace");
 result.media=await tx.$queryRawUnsafe("SELECT conname,pg_get_constraintdef(oid) AS def,convalidated FROM pg_constraint WHERE conrelid='rh_ai.session_media_uploads'::regclass AND conname IN ('session_media_uploads_extension_check','session_media_mime') ORDER BY conname");
 result.guard=await tx.$queryRawUnsafe("SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') AS body_hash,prosecdef,proconfig,proowner::regrole::text FROM pg_proc WHERE oid='rh_ai.check_session_media_ingest()'::regprocedure");
 await tx.$executeRawUnsafe("SET LOCAL search_path=pg_catalog");result.fingerprint=await tx.$queryRawUnsafe(catalogFingerprintSql(JSON.parse((await import('node:fs')).readFileSync('deploy/release-policy.json')).target.managedSchemas));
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
