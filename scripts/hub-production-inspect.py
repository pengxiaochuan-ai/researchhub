"""Read only one explicitly authorized public-article task; no workers/models."""
import json,re,subprocess
NODE=r'''
import{parseArticleContext}from'./server/hub-sources/article-evidence.mjs';import{createHash}from'node:crypto';import{readFileSync}from'node:fs';import{deflateSync}from'node:zlib';
import{readResearchRuntimeConfig}from'./server/research-runtime/config.mjs';import{runtimeDependencies}from'./server/research-runtime/dependencies.mjs';import{bindRuntimeTransactions,withDeploymentTransaction}from'./server/database/transactions.mjs';
const requestKey='hub-command-4183cb5d-ce5b-4c86-bdc8-2d6e5885d8d4',recordId='pmc-PMC13456779';let p;
try{const c=readResearchRuntimeConfig(process.env);if(c.identity.database!=='researchhub'||c.origin!=='https://hub.pengxc.com')throw Error('TARGET');const{load}=runtimeDependencies(c.core);p=new(load('prisma/prisma.service','PrismaService'))();await p.app.$connect();await p.elevated.$connect();const env=bindRuntimeTransactions({prisma:p,expected:c.identity});
const result=await withDeploymentTransaction(env,'direct',async tx=>{const jobs=await tx.knowledgeChatJob.findMany({where:{tenantId:c.scope.defaultTenantId,requestKey},take:2,select:{id:true,tenantId:true,accountId:true,sessionId:true,requestKey:true,status:true,text:true,payload:true,result:true,assistantMessageId:true,errorCode:true,attempts:true,startedAt:true,completedAt:true,createdAt:true}});if(jobs.length!==1)throw Error('ONE_TASK_REQUIRED');const j=jobs[0],s=await tx.session.findUnique({where:{id:j.sessionId},select:{id:true,tenantId:true,accountId:true,contextKey:true,agentId:true}});if(!s||s.tenantId!==j.tenantId||s.accountId!==j.accountId||parseArticleContext(s.contextKey)?.recordId!==recordId||j.payload?.articleInputHash!=='93848f8715c373f34fe9824fa8a65765efb8c90c698b5baddf7a36f2de7195a5'||j.text.trim()!=='解读下研究结果')throw Error('BINDING');const m=j.assistantMessageId?await tx.message.findFirst({where:{id:j.assistantMessageId,sessionId:s.id,tenantId:j.tenantId,role:'assistant'},select:{id:true,content:true,meta:true}}):null;const prov=m?.meta?.provenance??{};const usage=m?await tx.usageRecord.findMany({where:{tenantId:j.tenantId,sessionId:s.id,messageId:m.id},select:{provider:true,model:true,promptTokens:true,completionTokens:true,totalTokens:true,callCount:true,runtime:true,mode:true,usedMock:true,costEstimate:true,byModel:true,createdAt:true}}):[];
return{task:{id:j.id,sessionId:s.id,requestKey,status:j.status,attempts:j.attempts,startedAt:j.startedAt,completedAt:j.completedAt,createdAt:j.createdAt,errorCode:j.errorCode},question:j.text,inputHash:j.payload?.articleInputHash,responsePolicyVersion:j.payload?.articleResponsePolicyVersion,result:j.result?{runtime:j.result.runtime,usage:j.result.usage,usedMock:j.result.usedMock}:null,answer:m?.content,provenance:{runtime:prov.runtime,mode:prov.mode,articleModelInput:prov.articleModelInput,articleEvidence:prov.articleEvidence,articleResponseValidation:prov.articleResponseValidation,hubTools:prov.hubTools},usage};},{readOnly:true});
result.environment={executionProfile:c.executionProfile,core:c.core,modelEnabled:process.env.HUB_PAID_AI_ENABLED==='true'};result.sourceHashes={};for(const f of ['server/research-runtime/article-turn.mjs','server/research-runtime/providers.mjs','scripts/article-response-policy.mjs','scripts/article-response-numbers.mjs'])result.sourceHashes[f]=createHash('sha256').update(readFileSync(f)).digest('hex');result.databaseWrites=0;result.modelCalls=0;const raw=Buffer.from(JSON.stringify(result));if(raw.length>120000)throw Error('BOUNDED_OUTPUT');console.log('ARTICLE_TASK_ZLIB:'+deflateSync(raw).toString('base64'));
}catch(e){console.log(JSON.stringify({status:'stopped',code:/^[A-Z_]{1,80}$/.test(e.message)?e.message:'ARTICLE_TASK_READ_FAILED'}));process.exitCode=1;}finally{await p?.app?.$disconnect();await p?.elevated?.$disconnect();}
'''
def run(args,stdin=None):
 r=subprocess.run(args,input=stdin,universal_newlines=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=100)
 if r.returncode: raise ValueError('ARTICLE_TASK_COMMAND_FAILED')
 return r.stdout.strip()
def main():
 ids=run(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-api']).splitlines()
 if len(ids)!=1 or not re.fullmatch('[a-f0-9]{12,64}',ids[0]):raise ValueError('ARTICLE_TASK_CONTAINER_REQUIRED')
 before=run(['docker','ps','--format','{{.ID}} {{.Image}}']);out=run(['docker','exec','-i',ids[0],'node','--input-type=module','-'],NODE)
 if before!=run(['docker','ps','--format','{{.ID}} {{.Image}}']):raise ValueError('ARTICLE_TASK_CONTAINERS_CHANGED')
 if not out.startswith('ARTICLE_TASK_ZLIB:') or len(out)>20000:raise ValueError('ARTICLE_TASK_OUTPUT_REJECTED')
 print(out)
if __name__=='__main__':
 try: main()
 except Exception as e:
  print(json.dumps({'status':'stopped','code':str(e) if re.fullmatch('[A-Z_]{1,80}',str(e)) else 'ARTICLE_TASK_INSPECT_FAILED'}));raise SystemExit(1)
