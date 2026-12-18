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

const result={status:'hub-production-inspected',configured:Object.fromEntries(['SMTP_HOST','SMTP_USER','SMTP_PASS','HUB_MAIL_MODE','HUB_SYNTHETIC_STUDY_IDS','RESEARCH_METHODS_WORKER_TOKEN','RESEARCH_METHODS_WORKER_URL','RH_EEGLAB_PYTHON'].map(k=>[k,Boolean(process.env[k])]))};
 const study='rh-study-05037b13-f967-41a0-90a5-f8cbe8bda23f';
 await withDeploymentTransaction(env,'direct',async tx=>{
 result.features=await tx.tenantFeatureEntitlement.findMany({where:{tenantId:tenant},select:{featureKey:true,enabled:true}});
result.media=await tx.$queryRawUnsafe("select conname,pg_get_constraintdef(oid) as def from pg_constraint where conname in ('session_media_uploads_extension_check','session_media_mime')");
 const bound=await tx.$queryRawUnsafe("select execution_project_id as id from rh_research.study_binding where tenant_id=$1 and id=$2",tenant,study);
 if(bound.length!==1){result.missing=true;return}
 const scope={tenantId:tenant,researchProjectId:bound[0].id};
 const policies=await tx.studyExecutionPolicyVersion.findMany({where:scope,select:{sections:true,status:true}});
 result.policies=policies.map(p=>[p.status,p.sections?.dataUse?.status,p.sections?.dataUse?.rules?.scope]);
 result.codes=await tx.visitPlan.findMany({where:scope,select:{code:true}});
 const verify=load('study-operations/formal-response-history','verifyFormalRevisionEnvelope');
 const rev=await tx.$queryRawUnsafe('SELECT * FROM public.form_response_revision WHERE "tenantId"=$1 AND "researchProjectId"=$2',tenant,bound[0].id);
 result.timezone=await tx.$queryRawUnsafe('SHOW TIMEZONE');
 result.revisions=rev.map(r=>{let match=[];for(const h of [0,-8,8])try{verify({...r,createdAt:new Date(+r.createdAt+h*3600000)});match.push(h)}catch{}
 return {source:r.source,version:r.hashVersion,timestamp:r.createdAt?.toISOString(),match,hasTime:r.sourceSubmittedAt!==null,hasScore:r.score!==null,changes:Object.keys(r.changes??{})}});
 result.actions=await tx.$queryRawUnsafe('select action,count(*)::int n from rh_research.operation where tenant_id=$1 and target_id=$2 group by 1',tenant,study);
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
