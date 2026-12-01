import json,subprocess
api=subprocess.check_output(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-api'],universal_newlines=True).strip()
assert len(api.splitlines())==1
node="import{readResearchRuntimeConfig}from'./server/research-runtime/config.mjs';import{runtimeDependencies}from'./server/research-runtime/dependencies.mjs';import{bindRuntimeTransactions,withDeploymentTransaction}from'./server/database/transactions.mjs';const c=readResearchRuntimeConfig(process.env);if(c.identity.database!=='researchhub')throw Error('WRONG_DATABASE');const {load}=runtimeDependencies(c.core),p=new(load('prisma/prisma.service','PrismaService'))();try{await p.app.$connect();await p.elevated.$connect();const e=bindRuntimeTransactions({prisma:p,expected:c.identity});const rows=await withDeploymentTransaction(e,'direct',tx=>tx.$queryRawUnsafe(`SELECT m.state, m.deleted_at IS NOT NULL AS removed, t.status,t.stage,t.progress, t.\"errorCode\" AS error_code, LEFT(t.\"errorMessage\",200) AS error_message, t.\"createdAt\" AS created, t.\"startedAt\" AS started, t.\"finishedAt\" AS finished, t.\"leaseExpiresAt\" AS lease,d.status AS doc_status, d.reviewed,now() AS clock, t.id AS task_id FROM rh_ai.session_materials m LEFT JOIN public.knowledge_import_task t ON t.id=m.import_task_id LEFT JOIN public.knowledge_doc d ON d.id=t.\"docId\" WHERE m.session_id=$1 AND m.tenant_id=$2 AND m.source_sha256=$3 ORDER BY m.created_at DESC LIMIT 6`,'cmwz50kfe007fqg077gvbqz2l',c.identity.tenantId,'733d37edf8b6de15fcf8b35ce70cc094293a2eae11ce4e8ec14582728e9e800e'),{readOnly:true});console.log(JSON.stringify({status:'attachment-inspected',rows}));}finally{await p.app.$disconnect();await p.elevated.$disconnect()}"
print(subprocess.check_output(['docker','exec',api,'node','--input-type=module','-e',node],universal_newlines=True))

parser=subprocess.check_output(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-doc-parser'],universal_newlines=True).strip()
assert len(parser.splitlines())==1
print(subprocess.check_output(['docker','inspect','--format','{{.RestartCount}} {{.State.OOMKilled}} {{.State.Health.Status}}',parser],universal_newlines=True))
probe=r'''import glob,json
rows=[]
for path in glob.glob('/proc/[0-9]*/cmdline'):
 try:
  with open(path,'rb') as f: args=f.read().split(bytes([0]))
  if len(args)>4 and args[1].endswith(b'/run.py') and args[2:4]==[b'pdf-range',b'--start']: rows.append(int(args[4]))
 except (OSError,ValueError): pass
print(json.dumps({'activeRangeStarts':rows}))
'''
print(subprocess.check_output(['docker','exec',parser,'python','-c',probe],universal_newlines=True))
