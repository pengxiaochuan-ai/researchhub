#!/usr/bin/env python3
"""Bounded, read-only incident metadata through the existing Hub API container."""
import json
import re
import subprocess

NODE = r'''
import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs';
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs';
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs';
let prisma;
try{
 const config=readResearchRuntimeConfig(process.env),tenant=config.identity.tenantId;
 if(config.identity.database!=='researchhub'||tenant!=='rh-kb-local-b0e2af9d-tenant')throw Error('WRONG_SCOPE');
 const {load}=runtimeDependencies(config.core);
 prisma=new (load('prisma/prisma.service','PrismaService'))();
 await prisma.app.$connect();await prisma.elevated.$connect();
 const env=bindRuntimeTransactions({prisma,expected:config.identity});
 const groups=await withDeploymentTransaction(env,'direct',tx=>tx.$queryRaw`
  SELECT r.working_state AS state,(r.approved_version_no IS NOT NULL) AS approved,coalesce(p.source_kind,'missing') AS source,
   CASE WHEN p.source_kind='author' AND p.source_bindings='[]'::jsonb THEN 'original'
        WHEN p.source_kind='artifact' AND jsonb_array_length(p.source_bindings)=1
        AND p.source_bindings->0->>'kind'='artifact' AND p.source_bindings->0->>'id' LIKE 'rh-formal-report-%'
        AND p.source_bindings->0->'version'='1'::jsonb AND coalesce(p.source_bindings->0->>'contentHash','')~'^[a-f0-9]{64}$'
        THEN 'supported-report-shape' ELSE 'other' END AS shape,
   (r.asset_id LIKE 'rhab-%') AS business,
   EXISTS(SELECT 1 FROM rh_research.study_binding b WHERE b.tenant_id=r.tenant_id AND b.hub_key='lingshu-xinyu' AND b.study_group_id=r.study_group_id AND b.execution_project_id=r.research_project_id) AS bound,
   CASE WHEN r.owner_account_id=replace(${tenant},'-tenant','-owner') THEN 'owner'
        WHEN r.owner_account_id=replace(${tenant},'-tenant','-admin') THEN 'admin' ELSE 'other' END AS actor_group,
   count(*)::int AS count
  FROM rh_asset.asset_registry r
  LEFT JOIN rh_asset.version_policy p ON p.tenant_id=r.tenant_id AND p.asset_id=r.asset_id AND p.version_no=coalesce(r.approved_version_no,r.working_version_no)
  WHERE r.tenant_id=${tenant} AND r.deleted_at IS NULL
  GROUP BY 1,2,3,4,5,6,7 ORDER BY 1,2,3,4,5,6,7`,{readOnly:true});
 console.log(JSON.stringify({status:'hub-production-inspected',groups}));
}catch(error){console.log(JSON.stringify({status:'read-failed',code:typeof error?.code==='string'?error.code:'GENERIC'}));process.exitCode=1;}
finally{await prisma?.app?.$disconnect();await prisma?.elevated?.$disconnect();}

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
