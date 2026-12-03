import json,pathlib,subprocess,hashlib,re,os
def main():
 import oss2
 path=pathlib.Path('/srv/researchhub/ops/.env.release')
 if path.is_symlink() or not path.is_file() or path.stat().st_size>65536:raise ValueError('BASELINE_CONFIG_REJECTED')
 values={}
 for line in path.read_text().splitlines():
  key,sep,value=line.partition('=')
  if sep and key in ['S3_ACCESS_KEY','S3_SECRET_KEY','S3_ENDPOINT','S3_BUCKET']:values[key]=value
 if len(values)!=4:raise ValueError('BASELINE_KEYS_UNAVAILABLE')
 store=oss2.Bucket(oss2.Auth(values['S3_ACCESS_KEY'],values['S3_SECRET_KEY']),values['S3_ENDPOINT'],values['S3_BUCKET'],connect_timeout=10)
 current=json.loads(store.get_object('releases/researchhub/current-release.json').read())
 tag=current.get('tag','');sha=current.get('manifestSha256','')
 if not re.fullmatch('hub-runtime-[a-f0-9]{8}-[0-9]+',tag) or not re.fullmatch('[a-f0-9]{64}',sha):raise ValueError('BASELINE_POINTER_REJECTED')
 raw=store.get_object('releases/researchhub/'+tag+'/runtime-release.json').read()
 if len(raw)>262144 or hashlib.sha256(raw).hexdigest()!=sha:raise ValueError('BASELINE_DIGEST_REJECTED')
 manifest=json.loads(raw)
 def run(args):return subprocess.check_output(args,stderr=subprocess.DEVNULL,timeout=20).decode()
 ids=run(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-api']).split()
 if len(ids)!=1:raise ValueError('BASELINE_OWNED_API_REQUIRED')
 x=json.loads(run(['docker','inspect',ids[0]]))[0];labels=x['Config'].get('Labels') or {}
 if labels.get('com.docker.compose.project')!='researchhub-backend' or labels.get('com.docker.compose.service')!='researchhub-api':raise ValueError('BASELINE_OWNER_REJECTED')
 own=json.loads(run(['docker','exec',ids[0],'node','-e',"const fs=require('node:fs');const r=JSON.parse(fs.readFileSync('/opt/researchhub/release.json','utf8'));const counters={};for(const p of ['/sys/fs/cgroup/memory.events','/sys/fs/cgroup/memory/memory.oom_control','/sys/fs/cgroup/memory/memory.max_usage_in_bytes'])try{counters[p.split('/').pop()]=fs.readFileSync(p,'utf8').trim()}catch{};console.log(JSON.stringify({sourceGit:r.sourceGit,coreDigest:r.coreDigest,counters}));"]))
 memory={}
 for line in pathlib.Path('/proc/meminfo').read_text().splitlines():
  key,_,value=line.partition(':')
  if key in ['MemTotal','MemAvailable']:memory[key+'KB']=int(value.split()[0])
 chat=json.loads(subprocess.run(['docker','exec','-i',ids[0],'node','--input-type=module','-'],input="\nimport {readResearchRuntimeConfig} from './server/research-runtime/config.mjs';\nimport {runtimeDependencies} from './server/research-runtime/dependencies.mjs';\nimport {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs';\nconst c=readResearchRuntimeConfig(process.env);let p;\ntry{\n if(c.identity.database!=='researchhub'||c.scope.defaultTenantId!=='rh-kb-local-b0e2af9d-tenant')throw Error('TARGET');\n const {load}=runtimeDependencies(c.core);p=new(load('prisma/prisma.service','PrismaService'))();await p.app.$connect();await p.elevated.$connect();const env=bindRuntimeTransactions({prisma:p,expected:c.identity});\n const result=await withDeploymentTransaction(env,'direct',async tx=>{\n  const tenantId=c.scope.defaultTenantId,agentId=tenantId+'-kb-research',sessionId='cmx7ghmiq0007o607snjro0s8';\n  const active=await tx.agentConfig.findFirst({where:{tenantId,agentId,active:true,archivedAt:null},orderBy:{version:'desc'},select:{version:true,model:true}});if(!active)throw Error('CONFIG');\n  const route=await load('common/model-route-resolver','resolveConfiguredDeepSeekModelRoute')(tx,tenantId,active.model);\n  const session=await tx.session.findFirst({where:{id:sessionId,tenantId,accountId:tenantId.replace(/-tenant$/,'-admin'),deletedAt:null},select:{id:true,accountId:true,studyGroupId:true,researchProjectId:true,contextKey:true}});if(!session)throw Error('SESSION');\n  const jobs=await tx.knowledgeChatJob.findMany({where:{tenantId,sessionId,accountId:session.accountId},orderBy:{createdAt:'asc'},take:5,select:{id:true,status:true,createdAt:true,assistantMessageId:true,errorCode:true,payload:true}});\n  return{configurationVersion:active.version,provider:route.provider,model:route.model,maxTokens:route.maxTokens,fallbackCount:route.fallbacks?.length??0,secretPresent:Boolean(process.env[route.secretRef||'DEEPSEEK_API_KEY']),session,jobs:jobs.map(({payload,...j})=>({...j,maxCostMicroCny:payload?.hubModelBudget?.maxCostMicroCny??null}))};\n },{readOnly:true});\n result.executionProfile=c.executionProfile;result.modelEnabled=process.env.HUB_PAID_AI_ENABLED==='true';result.modelCalls=0;result.writes=0;console.log(JSON.stringify(result));\n}catch{console.error('HUB_CHAT_ROUTE_READ_FAILED');process.exitCode=1;}finally{await p?.app?.$disconnect();await p?.elevated?.$disconnect();}\n",stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,universal_newlines=True,timeout=45,check=True).stdout)
 print(json.dumps({'chat':chat,'schema':'hub-chat-opencode-readonly.v1','host':{'logicalCpus':os.cpu_count(),**memory},'tag':tag,'manifestSha256':sha,'releaseGit':manifest.get('releaseGit'),'components':manifest.get('components'),'ownedApi':own,'memoryLimit':x['HostConfig'].get('Memory'),'mainProcessOOMKilled':x['State'].get('OOMKilled'),'restartCount':x.get('RestartCount'),'writes':0,'modelCalls':0,'credentialsPrinted':False}))
if __name__=='__main__':
 try:main()
 except Exception as e:print(json.dumps({'status':'stopped','kind':type(e).__name__,'httpStatus':getattr(e,'status',None),'writes':0,'modelCalls':0}));raise SystemExit(1)
