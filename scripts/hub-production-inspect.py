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

const study='rh-study-05037b13-f967-41a0-90a5-f8cbe8bda23f',id='rhab-ebd0f360-a534-4303-a036-c0ffbfc958c8';
const diag={status:'hub-production-inspected',pool:['DATABASE_URL','DIRECT_URL'].map(k=>Number(new URL(process.env[k]).searchParams.get('connection_limit')))};
const safe=e=>({code:[e.code,e.meta?.code].filter(x=>/^[A-Z0-9_]{3,58}$/.test(x??'')),frame:[...String(e.stack).matchAll(/([\w-]+\.(?:ts|mjs|js):\d+:\d+)/g)].map(x=>x[1]).slice(0,9),type:e.constructor.name,perm:String(e.message).match(/(?:permission denied for (?:table|schema|relation) [a-z_]+|relation "[a-z_\.]+?" does not exist)/)?.[0]});
try{
const user=await withDeploymentTransaction(env,'direct',async tx=>{
 const [r]=await tx.$queryRawUnsafe('SELECT owner_account_id as "accountId",study_group_id AS "studyGroupId",research_project_id AS "researchProjectId" FROM rh_asset.asset_registry WHERE tenant_id=$1 AND asset_id=$2',tenant,id);
 return {...r,tenantId:tenant,...await tx.account.findFirstOrThrow({where:{id:r.accountId,tenantId:tenant,status:'active'},select:{username:true,authVersion:true,role:true,isTenantAdmin:true}})};
},{readOnly:true});
const set=async tx=>tx.$executeRawUnsafe("SELECT set_config('app.study_group_id',$1,true),set_config('app.research_project_id',$2,true),set_config('app.account_id',$3,true),set_config('app.auth_version',$4,true)",user.studyGroupId,user.researchProjectId,user.accountId,String(user.authVersion));
await withDeploymentTransaction(env,'app',async tx=>{
 diag.routines=await tx.$queryRawUnsafe("select proname,has_function_privilege(current_user,p.oid,'EXECUTE') usable from pg_proc p join pg_namespace n on p.pronamespace=n.oid where n.nspname='rh_hub_asset' and proname in ('read_source','report_bundle','report_basic_current')");
 diag.tables=await tx.$queryRawUnsafe("select relname,has_table_privilege(current_user,c.oid,'SELECT') r,has_table_privilege(current_user,c.oid,'INSERT') w from pg_class c join pg_namespace n on c.relnamespace=n.oid where n.nspname='rh_asset' and (relname like '%basis%event' or relname like '%consent%event')");
 diag.locks=await tx.$queryRawUnsafe("select wait_event_type as kind,count(*)::int n from pg_stat_activity where datname=current_database() group by wait_event_type");
 diag.rls=await tx.$queryRawUnsafe("select tablename,qual from pg_policies where schemaname='rh_research' and tablename in ('study_binding','project_intent')");
 await tx.$executeRawUnsafe("SELECT set_config('app.account_id',$1,true),set_config('app.auth_version',$2,true)",user.accountId,String(user.authVersion));
 diag.pre=await tx.$queryRawUnsafe('SELECT count(*)::int n FROM rh_research.study_binding WHERE tenant_id=$1 and id=$2',tenant,study);
 await set(tx);
 diag.post=await tx.$queryRawUnsafe('SELECT count(*)::int n FROM rh_research.study_binding WHERE tenant_id=$1 and id=$2',tenant,study);
},{readOnly:true});
const {createResearchStudiesService}=await import('./server/research-studies/commands.mjs'),{createRuntimeAssets}=await import('./server/research-runtime/assets.mjs'),{createT15AnalysisCore}=await import('./server/research-analysis/t15-analysis-core.mjs'),{createT15AnalysisService}=await import('./server/research-analysis/t15-analysis-service.mjs'),{createT17Reports}=await import('./server/research-analysis/t17-reports.mjs');
const lock=load('common/worker-publication','lockAuthorizationMutation');
const studies=createResearchStudiesService({prisma,scope:config.scope,lockAuthorization:lock,createResearchProject:()=>{throw Error('DENIED')}});
const storage=createRuntimeStorage({load,require,settings:storageSettings(process.env)});
const analysis=createT15AnalysisService({studies,core:createT15AnalysisCore({load,requireApprovedSyntheticScope:true})});
const reports=createT17Reports({studies,analysis,storage,load,deploymentScope:config.scope});
const assets=createRuntimeAssets({config,foundation:{transactionEnv:env,storage,ids:{tenant},runtimePolicy:{origin:config.origin}},load,require,readReport:reports.readForAssetInTransaction});
const tick=Date.now();
try{const answer=await assets.reportQa.status(user,id,2);diag.qa=answer.state;}catch(e){diag.qa=safe(e)}
diag.elapsed=Date.now()-tick;
}catch(e){diag.fault=safe(e)}
console.log(JSON.stringify(diag))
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
