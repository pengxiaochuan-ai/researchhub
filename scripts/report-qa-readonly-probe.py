"""One incident, no input or raw log exports. Runs on the existing readonly runner."""
import collections
import datetime
import json
import re
import pathlib
import subprocess

NODE = r"""
import{readResearchRuntimeConfig}from'./server/research-runtime/config.mjs';
import{runtimeDependencies}from'./server/research-runtime/dependencies.mjs';
import{bindRuntimeTransactions,withDeploymentTransaction}from'./server/database/transactions.mjs';
// REPORT_PREVIEW_SOURCE
const c=readResearchRuntimeConfig(process.env),tenantId='rh-kb-local-b0e2af9d-tenant',accountId=tenantId.replace(/-tenant$/,'-admin');
if(c.identity.database!=='researchhub'||c.identity.tenantId!==tenantId)throw Error('TARGET');
const {load}=runtimeDependencies(c.core),p=new(load('prisma/prisma.service','PrismaService'))();
const db=bindRuntimeTransactions({prisma:p,expected:c.identity});
function measured(reason) {
 const prefix='报告解读用量待核对 ';
 if(typeof reason!=='string'||!reason.startsWith(prefix)||reason.length>500)return null;
 let value;
 try{value=JSON.parse(reason.slice(prefix.length))}catch{return null}
 if(!['preflight','dispatch','headers','body'].includes(value?.stage))return null;
 const out={stage:value.stage};
 for(const k of ['preflightMs','providerMs','firstResponseMs'])
  if(Number.isSafeInteger(value[k])&&value[k]>=0&&value[k]<=600000)out[k]=value[k];
 if(Number.isInteger(value.httpStatus)&&value.httpStatus>=100&&value.httpStatus<=599)out.httpStatus=value.httpStatus;
 return out;
}
const at=(t)=>new Date('2026-12-22T'+t+'Z');
try{
 const data=await withDeploymentTransaction(db,'direct',async tx=>{
 const where={tenantId,accountId,OR:[
  {createdAt:{gte:at('10:53:40'),lt:at('11:08:00')}},
  {createdAt:{gte:at('15:35:55'),lt:at('15:37:45')}}
 ]};
 const expected=[['10:54:10.342',8480],['10:57:06.575',8480],['11:04:14.059',8440],['15:35:59.030',8480]];
 const reservations=await tx.tokenQuotaReservation.findMany({where:{...where,requestKey:{startsWith:'report-qa:'}},
  select:{id:true,status:true,actualTokens:true,reservedTokens:true,createdAt:true,reconciliationUsageRecordId:true},take:6});
 const events=await tx.auditLog.findMany({where:{...where,action:{in:['hub.report.interpretation.started','hub.report.interpretation.settled','token_quota_reconciliation_required','token_quota_reconciliation_settled','token_quota_reconciliation_released']}},
  select:{action:true,meta:true,createdAt:true,target:true},take:100});
 const usage=await tx.usageRecord.findMany({where:{...where,mode:'report-qa',provider:'deepseek',usedMock:false},select:{id:true,createdAt:true,callCount:true,promptTokens:true,completionTokens:true,totalTokens:true},take:16});
 const attempts=expected.map(([time,n])=>{
 const match=reservations.filter(row=>Math.abs(row.createdAt-at(time))<1000&&row.reservedTokens===BigInt(n));
 if(match.length!==1)return {time,matches:match.length};
 const r=match[0],e=events.filter(v=>v.meta?.reservationId===r.id),a=e.filter(v=>v.action==='hub.report.interpretation.started');
 const held=e.filter(v=>v.action==='token_quota_reconciliation_required'&&v.meta.source==='report-qa');
 const settled=e.filter(v=>v.action==='hub.report.interpretation.settled');
 return {time,reserved:n,state:['active','settled','released','reconciliation_required'].includes(r.status)?r.status:'other',actual:r.actualTokens?.toString()??null,
 starts:a.length,startedMs:a.map(v=>v.createdAt-r.createdAt),holdMs:held.map(v=>v.createdAt-r.createdAt),
 sameAsset:a.length===1&&held.length===1&&a[0].target===held[0].target,
 timing:held.map(v=>measured(v.meta.reason)),knownParts:held.map(v=>v.meta?.partialUsage?.length??0),settled:settled.length,
 usage:usage.filter(v=>v.id===r.reconciliationUsageRecordId||settled.some(i=>i.meta.usageId===v.id)).map(({id,...v})=>v)};
 });
 const pool=await tx.$queryRawUnsafe("SELECT count(*)::int AS connections, count(*) FILTER (WHERE state='active')::int AS active,count(*) FILTER (WHERE wait_event_type='Lock')::int AS blocked, current_setting('max_connections')::int AS max FROM pg_stat_activity WHERE datname=current_database()");
 // Compare only the affected tenant's aggregate with the provider's hourly chart.
 // Exclude other models, synthetic usage and anything outside the fixed business day.
 const hourly=await tx.$queryRawUnsafe(`SELECT extract(hour from "createdAt" + interval '8 hours')::integer AS hour,
    SUM("callCount")::integer AS calls, SUM("totalTokens")::integer AS tokens
    FROM public.usage_record WHERE "tenantId"=$1 AND NOT "usedMock" AND model='deepseek-v4-pro'
    AND provider='deepseek' AND "createdAt">=timestamp '2026-12-21 16:00:00'
    AND "createdAt"<timestamp '2026-12-22 16:00:00' GROUP BY 1 ORDER BY 1`,tenantId);
 // Only a capability bit, never account details. Release may be on a later day.
 const hasPlatformOperator=!!await tx.account.findFirst({where:{tenantId,role:'platform_admin',status:'active',isTenantAdmin:false,
  tenant:{status:'active'}},select:{id:true}});
 const candidates=reservations.filter(r=>+r.createdAt===+at('15:35:59.030')&&r.reservedTokens===8480n);
 const single=candidates.length===1?candidates[0]:null;
 const receiptCount=single?await tx.auditLog.count({where:{tenantId,target:single.id,action:'token_quota_reconciliation_released',
  meta:{path:['reservationId'],equals:single.id}}}):null;
 let preview=null;
 if(single?.status==='reconciliation_required'&&typeof inspectPaired==='function'){
  try{preview=(await inspectPaired(tx,tenantId)).preview}catch{preview='unverified'}
 }
 return {attempts,reportUsageRows:usage.length,pool:pool[0],hourly,hasPlatformOperator,receiptCount,preview};
 },{readOnly:true});
 for(const role of ['DATABASE_URL','DIRECT_URL']){
  const params=new URL(process.env[role]).searchParams;
  data[role==='DATABASE_URL'?'appLimits':'directLimits']={};
  for(const k of ['connection_limit','pool_timeout']){
   const v=params.get(k);
   data[role==='DATABASE_URL'?'appLimits':'directLimits'][k]=/^\d{1,5}$/.test(v||'')?Number(v):null;
  }
 }
 const before=Date.now();
 try{
   const res=await fetch('https://api.deepseek.com/models',{redirect:'error',signal:AbortSignal.timeout(10000)});
   data.providerReachability={status:res.status,ms:Date.now()-before};await res.body?.cancel();
 }catch(e){data.providerReachability={response:false,ms:Date.now()-before,timeout:e.name==='TimeoutError'}}
 console.log(JSON.stringify(data));
}finally{await p.app.$disconnect();await p.elevated.$disconnect()}
"""

def run(args, body=None):
    out = subprocess.run(args, input=body, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                         universal_newlines=True, timeout=42, check=True)
    return out.stdout

def gateway():
    root = pathlib.Path('/var/log/nginx')
    logs = {root/'access.log', root/'error.log'}
    directives = {}
    hosts = []
    for path in sorted(pathlib.Path('/etc/nginx/conf.d').glob('*.conf'))[:40]:
        data = path.read_text(errors='ignore')[:300000]
        if not re.search(r'(?m)^\s*server_name\s+[^;]*\bhub\.pengxc\.com\b', data):
            continue
        hosts.append(path)
        for name in ['proxy_read_timeout','proxy_connect_timeout','proxy_send_timeout','proxy_next_upstream_tries','proxy_next_upstream_timeout','limit_req_status']:
            values = re.findall(r'(?m)^\s*'+name+r'\s+([0-9]{1,6}[smh]?)\s*;', data)
            if values:
                directives[name] = sorted(set(values))[:6]
        for key in ['limit_req','limit_conn','proxy_next_upstream','proxy_intercept_errors']:
            directives[key] = bool(re.search(r'(?m)^\s*'+key+r'\s+', data))
        directives['retry_non_idempotent'] = bool(re.search(r'(?m)^\s*proxy_next_upstream\s+[^;]*\bnon_idempotent\b',data))
        for log in re.findall(r'(?m)^\s*(?:access|error)_log\s+(/var/log/nginx/[A-Za-z0-9_.-]+\.log)\b',data):
            logs.add(pathlib.Path(log))
    codes = collections.Counter()
    errors = collections.Counter()
    rows = []
    observed = 0
    for path in sorted(logs)[:12]:
        if not path.is_file() or path.is_symlink():
            continue
        observed += 1
        with path.open('rb') as stream:
            stream.seek(max(0, path.stat().st_size-16000000))
            for raw in stream:
                line = raw[:4096].decode('utf8','ignore')
                if not re.search(r'/api/(?:research-assets|auth/me|hub-billing)(?:/|[ ?])',line):
                    continue
                m = re.search(r'\[22/Dec/2026:(\d\d:\d\d:\d\d) ([+-]\d{4})\]',line)
                if m:
                    dt = datetime.datetime.strptime('2026-12-22 '+m[1]+m[2],'%Y-%m-%d %H:%M:%S%z').astimezone(datetime.timezone.utc)
                    hm = dt.strftime('%H:%M:%S')
                    if not '10:53'<=hm<'11:37':
                        continue
                    code = re.search(r' HTTP/[\d.]+" (\d{3}) ',line)
                    if not code:
                        continue
                    if re.search(r'"POST /api/research-assets/[^ /?]+/versions/1/report-qa/generate ',line):
                        rows.append([hm,int(code[1])])
                    if code[1].startswith('5') or code[1]=='499':
                        codes[code[1]]+=1
                elif re.search(r'2026/12/22 (?:18:5[3-9]|19:[0-3]\d|10:5[3-9]|11:[0-3]\d)',line) and 'hub.pengxc.com' in line:
                    errors[next((s for s in ['upstream timed out','limiting requests','limiting connections','connect() failed','prematurely closed','reset by peer'] if s in line),'other')]+=1
    return dict(hubConfigs=len(hosts),logFiles=observed,settings=directives,generationUTC=rows[:15],errors=errors,apiStatuses=codes)

def backend(lines):
    kinds = collections.Counter()
    for line in lines.splitlines():
        for word in ['P2024','P2028','P2034','P1001','P1002','P1017','P2037','ETIMEDOUT','ECONNRESET','timed out','statement timeout','pool timeout','Transaction already closed','too many clients','DeepSeek 返回','HUB_OPENCODE','UND_ERR_CONNECT_TIMEOUT','REQUEST_IN_PROGRESS','reconciliation_required','DEADLOCK','AbortError','TimeoutError']:
            if word.lower() in line.lower():
                kinds[word]+=1
        for v in re.findall(r'DeepSeek 返回 (\d{3})',line):
            kinds['provider_'+v]+=1
    timings=re.findall(r'timeout for this transaction was (\d{1,7}) ms, however (\d{1,7}) ms',lines,re.I)
    labels=['Transaction already closed','Unable to start a transaction','expired transaction','Interactive transaction','expired','commit','begin transaction','rollback','query cannot be executed','findFirst','findMany','queryRaw','executeRaw','auditLog','account.find','tokenQuotaReservation','pool timeout']
    return dict(lines=len(lines.splitlines()),kinds=kinds,transactions=timings[:16],
                symptoms={k:lines.lower().count(k.lower()) for k in labels if k.lower() in lines.lower()})

def main():
    scope=['--filter','label=com.docker.compose.project=researchhub-backend',
           '--filter','label=com.docker.compose.service=researchhub-api']
    def api():
        ids=run(['docker','ps','-q']+scope).splitlines()
        if len(ids)!=1 or not re.fullmatch('[0-9a-f]{12,64}',ids[0]):
            raise ValueError()
        return ids[0]
    target=api()
    result={'incident':'report-qa-20261222'}
    try:
        result['db']=json.loads(run(['docker','exec','-i',target,'node','--input-type=module','-'],NODE).splitlines()[-1])
    except Exception:
        result['db']='unavailable'
    try:
        result['proxy']=gateway()
    except Exception:
        result['proxy']='unavailable'
    result['services']=[]
    for item in run(['docker','ps','-aq']+scope).splitlines()[:3]:
        if not re.fullmatch('[0-9a-f]{12,64}',item):
            continue
        logs=subprocess.run(['docker','logs','--since','2026-12-22T10:53:40Z','--until','2026-12-22T11:37:00Z','--tail','5000',item],
                            timeout=20,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        item_summary=dict(current=target==item,summary=backend(logs.stdout.decode('utf8','ignore')))
        if item==target:
            after=subprocess.run(['docker','logs','--since','2026-12-22T12:24:00Z','--until','2026-12-22T12:30:00Z','--tail','5000',item],
                                 timeout=20,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
            item_summary['afterRelease']=backend(after.stdout.decode('utf8','ignore')) if after.returncode==0 else 'unavailable'
            latest=subprocess.run(['docker','logs','--since','2026-12-22T15:35:50Z','--until','2026-12-22T15:37:45Z','--tail','5000',item],
                                  timeout=20,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
            item_summary['pairedTrial']=backend(latest.stdout.decode('utf8','ignore')) if latest.returncode==0 else 'unavailable'
        result['services'].append(item_summary)
    if api()!=target:
        raise ValueError()
    print(json.dumps(result,sort_keys=True,ensure_ascii=False))
    return 1 if result['db']=='unavailable' else 0

if __name__=='__main__':
    try:
        outcome=main()
    except Exception:
        print('{"status":"REPORT_QA_INSPECT_UNAVAILABLE"}')
        outcome=1
    raise SystemExit(outcome)
