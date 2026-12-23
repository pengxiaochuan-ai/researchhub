import {readFileSync} from 'node:fs';
import {program} from './report-command.mjs';
import {authority} from './once-402.mjs';
import {pathToFileURL} from 'node:url';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export function source(){
 const shared=read('report-reconcile.mjs');
 const locked=shared.slice(shared.indexOf('export async function locks('),shared.indexOf('// Reauthenticate'));
 const once=read('once-402.mjs').replace(/^import .*?;$/gm,'');
 return [program('preview'),locked,once].join('\n');
}
export function payload(info){
 authority(info);
 return source()+`
import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs';
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs';
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs';
try{
const config=readResearchRuntimeConfig();
const {load}=runtimeDependencies(config.core);
ensure(config.identity.database==='researchhub'&&config.identity.tenantId===config.scope.defaultTenantId&&config.scope.allowedTenantIds.length===1);
const prisma=new(load('prisma/prisma.service','PrismaService'))();
try{
 const db=bindRuntimeTransactions({prisma,expected:config.identity});
 const result=await withDeploymentTransaction(db,'direct',tx=>applyOnce(tx,config.identity.tenantId,${JSON.stringify(info)}));
 console.log(JSON.stringify(result));
}finally{await Promise.all([prisma.app.$disconnect(),prisma.elevated.$disconnect()]);}
}catch(e){
 const code=e?.operationCode||e?.code;
 const label=typeof code==='string'&&/^(?:[A-Z_]{2,40}|P[0-9]{4})$/.test(code)?code:'OPERATION_ERROR';
 const line=String(e?.stack).match(/eval1?\\]:(\\d+):/);
 console.log(JSON.stringify({failure:label,line:Number(line?.[1]||0)}))
}
`;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const e=process.env;
 const info={repo:e.GITHUB_REPOSITORY,repositoryId:e.GITHUB_REPOSITORY_ID,ref:e.GITHUB_REF,actor:e.GITHUB_ACTOR,
  trigger:e.GITHUB_TRIGGERING_ACTOR,actorId:e.GITHUB_ACTOR_ID,permission:e.VERIFIED_PERMISSION,event:e.GITHUB_EVENT_NAME,
  confirm:e.PREVIEW_DIGEST,attempt:e.GITHUB_RUN_ATTEMPT,run:e.GITHUB_RUN_ID,sha:e.GITHUB_SHA};
 const body=payload(info);
 const runner=`python3 - <<'PY'
import json,subprocess,re
def run(args,data=None):
 return subprocess.run(args, input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,universal_newlines=True,timeout=48,check=True).stdout
stage='CONTAINER'
try:
 ids=run(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-api']).split()
 assert len(ids)==1 and re.fullmatch('[0-9a-f]{12,64}',ids[0])
 stage='EXEC'
 output=run(['docker','exec','-i',ids[0],'node','--input-type=module','-'],${JSON.stringify(body)})
 stage='RECEIPT'
 receipt=json.loads(output.splitlines()[-1])
 if re.fullmatch('[A-Z0-9_]{2,40}',receipt.get('failure','')):
  print('STOP_'+receipt['failure']+'_'+str(int(receipt['line'])))
  raise SystemExit(1)
 assert receipt['state']=='released' and receipt['amount']=='8480' and receipt['actual']=='0' and receipt['audits']==1 and receipt['historicalPending']==3
 print('SINGLE_REPORT_RELEASE_VERIFIED')
except subprocess.CalledProcessError as e:
 print('STOP_NODE' if e.returncode!=0 else 'STOP_PROCESS')
 raise SystemExit(1)
except Exception:
 print('STOP_'+stage+'_CHECK_RECEIPT')
 raise SystemExit(1)
PY
`;
 const encoded=Buffer.from(runner).toString('base64');
 if(encoded.length>24000)throw Error('COMMAND_SIZE');
 process.stdout.write(encoded);
}
