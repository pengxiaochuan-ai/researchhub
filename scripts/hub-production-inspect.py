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

const {subscribe}=await import('node:diagnostics_channel');
subscribe('http.server.request.start',({request:req})=>{
 if(!req.url.endsWith('completions'))return;let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{try{const input=JSON.parse(raw);info.times=(info.times||[]).concat(Date.now()-info.start);info.harnessTools=input.tools?.map(t=>t.function.name);info.summary=input.messages.filter(m=>m.role==='tool').map(m=>[m.content.length,m.content.length<660?m.content.replace(/[a-f0-9]{22,}/g,'...').slice(0,132):'long']);}catch{}})
});
 const {runSmartSearch}=await import('./server/ai-agent/smart-search-runtime.mjs'),{startHubPreflightRuntime}=await import('./server/ai-agent/opencode-runtime.mjs');
 const {fetchPublicPage}=await import('./server/ai-agent/public-web-fetch.mjs');
 const info={status:'hub-production-inspected',start:Date.now(),tools:[],calls:0,reads:0};
 const url='https://www.strobe-statement.org/';
 try{await runSmartSearch({tenantId:tenant,query:'search site:strobe-statement.org reporting guidelines',networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,tokenBudget:12288,signal:AbortSignal.timeout(71000),
 recordUsage:()=>{},readPage:async(url,options)=>{info.reads++;try{let page=await fetchPublicPage(url,options);info.length=page.text.length;return page}catch(e){info.pageError=e.code||e.name;throw e}},
 providerCall:async()=>{if(info.calls++)throw Error('END_FREE_TEST');return {toolCalls:[{id:'call_test',name:'websearch',arguments:JSON.stringify({query:'STROBE reporting guidelines',numResults:3})}],usedMock:false,usage:{totalTokens:2,promptTokens:1,completionTokens:1}}},
 startRuntime:async args=>{const r=await startHubPreflightRuntime(args),f=r.client.sendMessage.bind(r.client);
 try{const m=await r.client.json('/api/mcp');info.mcp=JSON.stringify(m).match(/connected|unavailable|failed|disabled|error/ig);}catch{}r.client.sendMessage=async(sid,opts)=>{try{return await f(sid,opts)}finally{const messages=await r.client.listMessages(sid,{});info.tools=messages.flatMap(m=>m.parts??[]).filter(p=>p.type==='tool').map(p=>[p.tool,p.state?.status,(p.state?.error||'').slice(0,55),p.state?.output?.length])}};
 return r}})}catch(e){info.error=/^[A-Z_]+$/.test(e.message)?e.message:e.name; info.stage=e.stack?.split('\n').slice(1,3).map(x=>x.match(/([a-z-]+\.mjs:\d+:\d+)/)?.[0])}
 info.ms=Date.now()-info.start;console.log(JSON.stringify(info));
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
