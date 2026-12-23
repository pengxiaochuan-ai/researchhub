#!/usr/bin/env node
import { readResearchRuntimeConfig } from '../server/research-runtime/config.mjs';
import { runtimeDependencies } from '../server/research-runtime/dependencies.mjs';
import { bindRuntimeTransactions, withDeploymentTransaction } from '../server/database/transactions.mjs';
import { operateLocalIdentity } from '../server/platform/operator.mjs';

async function run() {
  if (process.argv.length !== 2 || process.stdin.isTTY) throw Error();
  process.stdin.setEncoding('utf8');
  let data = '';
  for await (const chunk of process.stdin) {
    data += chunk;
    if (Buffer.byteLength(data) > 8192) throw Error();
  }
  const request = JSON.parse(data);
  const config = readResearchRuntimeConfig(process.env);
  const tenantId = config.scope.defaultTenantId;
  if (config.scope.allowedTenantIds.length !== 1 || config.identity.tenantId !== tenantId ||
      config.scope.controlPlaneEnabled || request?.tenantId !== tenantId) throw Error();
  const { load } = runtimeDependencies(config.core);
  const lock = load('common/worker-publication','lockAuthorizationMutation');
  const prisma = new (load('prisma/prisma.service','PrismaService'))();
  try {
    const db = bindRuntimeTransactions({prisma,expected:config.identity});
    const result = await withDeploymentTransaction(db,'direct',
      tx => operateLocalIdentity({tx,tenantId,lock}, request), {readOnly:request.action === 'status'});
    console.log(JSON.stringify(result));
  } finally {
    await Promise.all([prisma.app.$disconnect(),prisma.elevated.$disconnect()]);
  }
}
run().catch(error => {
  console.error(JSON.stringify({code:error?.operatorCode ?? 'PLATFORM_OPERATOR_CHECK_STATUS'}));
  process.exitCode = 1;
});
