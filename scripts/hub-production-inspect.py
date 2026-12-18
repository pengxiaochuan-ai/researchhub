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

const result=await withDeploymentTransaction(env,'direct',async tx=>{
return (await tx.$queryRawUnsafe(`SELECT pg_get_userbyid(p.proowner)=current_user as owns,pg_get_userbyid(c.relowner)=current_user as same_owner,pg_get_userbyid(n.nspowner)=current_user as owns_schema, (to_regclass('rh_asset.material_ai_basis_event') is null) as missing, (select count(*)::int from rh_asset.ai_use_consent_event) as n,
 (select count(*)::int from pg_trigger where tgrelid=c.oid and tgfoid=p.oid and tgenabled='O') as guards,
 encode(sha256(convert_to(trim(pg_get_functiondef(p.oid)), 'UTF8')),'hex') as fun,
 encode(sha256(convert_to(pg_get_constraintdef(k.oid), 'UTF8')),'hex') as chk,
 has_schema_privilege(current_user,'rh_asset','CREATE') as can_create, has_table_privilege($1::text,'rh_asset.ai_use_consent_event','INSERT') as current_write,
 exists(select 1 from pg_roles where rolname='aisci_app' and rolname=$1::text) as local_role
 FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid JOIN pg_class c ON c.relnamespace=n.oid JOIN pg_constraint k ON k.conrelid=c.oid WHERE p.oid='rh_asset.check_ai_consent_event()'::regprocedure AND c.relname='ai_use_consent_event' AND k.conname='report_ai_local_admission'`,config.identity.appRole))[0]}, {readOnly:true});
console.log(JSON.stringify({status:'hub-production-inspected',result}))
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
