#!/usr/bin/env python3
"""Approved capacity change 21 to 30 through the existing Hub API container."""
import json
import re
import subprocess

NODE = r'''
import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs';
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs';
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs';
const tenant='rh-kb-local-b0e2af9d-tenant';
const change='f01-capacity-30-20261218';
let prisma;
try {
 const config=readResearchRuntimeConfig(process.env);
 if(config.identity.database!=='researchhub'||config.identity.tenantId!==tenant||process.env.HUB_MAIL_MODE!=='smtp-registration')throw Error('F01_TARGET_MISMATCH');
 const {load}=runtimeDependencies(config.core);
 prisma=new (load('prisma/prisma.service','PrismaService'))();
 await prisma.app.$connect();await prisma.elevated.$connect();
 const env=bindRuntimeTransactions({prisma,expected:config.identity});
 const result=await withDeploymentTransaction(env,'direct',async tx=>{
  await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtextextended($1,0))','aisci-account-create:'+tenant);
  const row=await tx.tenant.findUnique({where:{id:tenant},select:{quotaSeats:true}});
  const used=await tx.account.count({where:{tenantId:tenant}});
  const prior=await tx.auditLog.count({where:{tenantId:tenant,action:'update_tenant',target:change}});
  if(row?.quotaSeats===30&&prior===1)return {alreadyApplied:true,quota:30,used};
  if(row?.quotaSeats!==21||prior!==0||used!==21)throw Error('F01_BASELINE_CHANGED');
  const written=await tx.tenant.updateMany({where:{id:tenant,quotaSeats:21},data:{quotaSeats:30}});
  if(written.count!==1)throw Error('F01_SEAT_WRITE_CONFLICT');
  await tx.auditLog.createMany({data:[{tenantId:tenant,action:'update_tenant',target:change,meta:{quotaSeats:30,previousQuotaSeats:21,source:'approved-ops',scope:'F01-production-acceptance'}}]});
  return {alreadyApplied:false,quota:30,used};
 });
 const readback=await withDeploymentTransaction(env,'direct',tx=>tx.tenant.findUnique({where:{id:tenant},select:{quotaSeats:true}}),{readOnly:true});
 const verified=await withDeploymentTransaction(env,'direct',tx=>tx.auditLog.count({where:{tenantId:tenant,action:'update_tenant',target:change}}),{readOnly:true});
 if(verified!==1||readback?.quotaSeats!==result.quota)throw Error('F01_SEAT_READBACK_MISMATCH');
 console.log(JSON.stringify({status:'f01-seat-verified',...result,previous:21,audits:verified}));
} catch(error) {
 console.log(JSON.stringify({status:'f01-seat-stopped',code:/^F01_[A-Z_]+$/.test(error?.message??'')?error.message:'F01_OPERATION_FAILED'}));
 process.exitCode=1;
} finally {
 await prisma?.app?.$disconnect();await prisma?.elevated?.$disconnect();
}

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
    if value.get('status') != 'f01-seat-verified':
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
