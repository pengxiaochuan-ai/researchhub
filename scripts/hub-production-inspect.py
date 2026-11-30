#!/usr/bin/env python3
"""Bounded, read-only incident metadata through the existing Hub API container."""
import json
import re
import subprocess

NODE = r'''
import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs';
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs';
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs';
const tenant='rh-kb-local-b0e2af9d-tenant';
const change='f01-one-registration-seat-20261130';
let prisma;
try {
 const config=readResearchRuntimeConfig(process.env);
 if(config.identity.database!=='researchhub'||config.identity.tenantId!==tenant||process.env.HUB_MAIL_MODE!=='smtp-registration')throw Error('F01_TARGET_MISMATCH');
 const {load}=runtimeDependencies(config.core);
 prisma=new (load('prisma/prisma.service','PrismaService'))();
 await prisma.app.$connect();await prisma.elevated.$connect();
 const env=bindRuntimeTransactions({prisma,expected:config.identity});

 const requestKey='70d7c04f-73b5-4b1f-beaa-0e8ac4b5764b';
 const rows=await withDeploymentTransaction(env,'direct',tx=>tx.$queryRawUnsafe(
   'SELECT "deliveryStatus", "messageId" IS NOT NULL AS "hasReceipt", "expiresAt", "consumedAt" IS NOT NULL AS consumed FROM account_action_challenge WHERE "tenantId"=$1 AND purpose=$2 AND "requestKey"=$3',tenant,'register',requestKey),{readOnly:true});
 if(rows.length!==1)throw Error('F01_CHALLENGE_NOT_FOUND');
 console.log(JSON.stringify({status:'hub-production-inspected',...rows[0]}));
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
