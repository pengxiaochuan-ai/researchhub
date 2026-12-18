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

const {createMaterialAccess}=await import('./server/ai-agent/session-materials-controller.mjs'),{createResearchStudiesService}=await import('./server/research-studies/commands.mjs'),{createDataAgentTargets}=await import('./server/ai-agent/data-agent-targets.mjs'),{createNativeSubjectProfileAdapter}=await import('./scripts/subject-profile-native.mjs'),{createSubjectProfileImports}=await import('./server/ai-agent/subject-profile-imports.mjs'),{coreLocation}=await import('./server/research-runtime/dependencies.mjs');
const sid='cmxsxe2fq0043oj07isdd27o9', studyId='rh-study-05037b13-f967-41a0-90a5-f8cbe8bda23f', preflightId='rh-data-plan-566b024e-cd29-49e7-8d37-69a75449d9d7';
const result={status:'hub-production-inspected',phase:'init'};
try{
 const user=await withDeploymentTransaction(env,'direct',async tx=>{
 const session=await tx.session.findFirstOrThrow({where:{id:sid,tenantId:tenant,deletedAt:null},select:{accountId:true,tenantId:true,studyGroupId:true,researchProjectId:true}});
 const account=await tx.account.findFirstOrThrow({where:{id:session.accountId,tenantId:tenant,isTenantAdmin:true,status:'active'},select:{authVersion:true,role:true,isTenantAdmin:true,username:true}});
 return {...session,...account};
 },{readOnly:true});
 const storage=createRuntimeStorage({load,require,settings:storageSettings(process.env)});await storage.onModuleInit();
 const access=createMaterialAccess({env,ids:{tenant},load});
 const studies=createResearchStudiesService({prisma,scope:config.scope,lockAuthorization:load('common/worker-publication','lockAuthorizationMutation'),createResearchProject:()=>{throw Error('DENIED')}});
 const source=createDataAgentTargets({studies,sourceAccess:access,authorizeIngest:load('ingest/ingest-authorization','authorizeIngestInTransaction')});
 const adapter=createNativeSubjectProfileAdapter({load,coreRoot:coreLocation(config.core)});
 const targets={withTarget:(u,sid,id,fn)=>source.withTarget(u,sid,id,async(tx,b)=>{
 result.phase='matching';const v=await fn(tx,b);result.phase=v.kind==='mapping_required'?'mapping':'planned';throw Error('ROLLBACK_PROFILE_TEST');})};
 const service=createSubjectProfileImports({access,targets,storage,native:{...adapter,inspect:async(...args)=>{result.phase='parse';const v=await adapter.inspect(...args);result.phase='parsed';result.ready=v.kind==='ready';return v}},lockCaptureScope:load('study-operations/protocol-migration-lock','lockCaptureScope')});
 result.phase='capture';await service.prepare(user,sid,{studyId,preflightId,requestKey:'check-'+crypto.randomUUID()});
}catch(e){
 result.code=[e.code,e.meta?.code,String(e.message).match(/PROFILE_IMPORT_[A-Z_]+/)?.[0]].filter(x=>/^[A-Z0-9_]{3,58}$/.test(x??''));
 result.type=e.constructor.name;result.frame=[...String(e.stack).matchAll(/([\w-]+\.(?:ts|mjs|js):\d+:\d+)/g)].map(x=>x[1]).slice(-6);
 result.permission=String(e.message).match(/permission denied for (?:table|schema|relation) [a-z_]+/)?.[0];
 result.rolledBack=e.message==='ROLLBACK_PROFILE_TEST';
}
console.log(JSON.stringify(result))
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
