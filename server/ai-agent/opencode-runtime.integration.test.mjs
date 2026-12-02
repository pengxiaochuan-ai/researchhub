import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test } from 'node:test';
import { prepareHubWorkspace, startHubPreflightRuntime } from './opencode-runtime.mjs';
import { hubOpenCodeBinary, HUB_OPENCODE_VERSION } from './opencode-installation.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const bin = await hubOpenCodeBinary();

test('pinned OpenCode V2 uses Hub isolated state and owned authenticated client without a model call', { timeout: 55000 }, async () => {
  assert.equal(existsSync(bin), true, 'OpenCode binary must be installed for this integration check');
  const paths = await prepareHubWorkspace({ root, deploymentId: 'hub-skills-preflight',
    tenantId: 'synthetic-runtime-check', mode: 'preflight', mcp: {},
    provider: { model: 'deepseek-v4-pro', baseURL: 'http://127.0.0.1:9/v1', apiKey: 'not-a-provider-key' } });
  const runtime = await startHubPreflightRuntime({ bin, paths });
  try {
    const session = await runtime.client.createSession('Hub isolated assembly; no provider execution');
    assert.match(session.id, /^ses_/);
    assert.deepEqual(await runtime.client.listMessages(session.id), []);
    assert.equal(runtime.version, HUB_OPENCODE_VERSION);
    assert.equal((await runtime.client.getInfo()).pid, runtime.pid);
    const unauthenticated = await fetch(`http://127.0.0.1:${runtime.port}/api/info`);
    assert.equal(unauthenticated.status, 401);
    const config = JSON.parse(readFileSync(paths.configPath, 'utf8'));
    assert.equal(config.default_agent, 'qiyan');
    assert.equal(config.providers.deepseek.settings.baseURL, 'http://127.0.0.1:9/v1');
    assert.deepEqual(config.permissions, [{action:'*',resource:'*',effect:'deny'}]);
    const actual = await runtime.client.getPath();
    assert.equal(actual.directory, paths.workspace);
    assert.ok((await runtime.client.listAgentNames()).includes('qiyan'));
    await assert.rejects(runtime.client.listMessages('ses_other'), /SESSION_NOT_OWNED/);
  } finally { await runtime.stop(); }
});

test('native OpenCode MCP child uses the same declared contact and request policy as Hub SDK calls', { timeout: 55000 }, async () => {
  const paths = await prepareHubWorkspace({ root, deploymentId: 'hub-skills-preflight', tenantId: 'native-mcp-policy', mode: 'preflight',
    provider: { model: 'deepseek-v4-pro', baseURL: 'http://127.0.0.1:9/v1', apiKey: 'not-a-provider-key' },
    mcp: { hub_pubmed: { type: 'local', command: [process.execPath, fileURLToPath(new URL('../../integrations/pubmed-mcp/launch.mjs', import.meta.url))], enabled: true, timeout: 25000 } } });
  const runtime = await startHubPreflightRuntime({ bin, paths });
  try {
    let status;
    const deadline = Date.now() + 25000;
    do {
      status = await runtime.client.json(runtime.client.locationPath('/api/mcp'));
      if (status.data?.find(server => server.name === 'hub_pubmed')?.status?.status === 'connected') break;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (Date.now() < deadline);
    assert.equal(status.data?.find(server => server.name === 'hub_pubmed')?.status?.status, 'connected');
    const trace = readFileSync(join(paths.workspace, 'egress.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    const policy = trace.find(e => e.phase === 'configuration');
    assert.equal(policy.contact, 'cooperation@pengxc.com');
    assert.equal(policy.maxRetries, 0);
    assert.equal(policy.maxConcurrent, 1);
  } finally { await runtime.stop(); }
});

test('two actual Hub tenants can hold different OpenCode ports simultaneously', { timeout: 55000 }, async () => {
  const input = { root, deploymentId: 'hub-skills-preflight', mode: 'preflight', mcp: {},
    provider: { model: 'deepseek-v4-pro', baseURL: 'http://127.0.0.1:9/v1', apiKey: 'not-a-provider-key' } };
  const first = await startHubPreflightRuntime({ bin, paths: await prepareHubWorkspace({ ...input, tenantId: 'parallel-one' }) });
  let second;
  try {
    second = await startHubPreflightRuntime({ bin, paths: await prepareHubWorkspace({ ...input, tenantId: 'parallel-two' }) });
    assert.notEqual(first.port, second.port);
    assert.notEqual((await first.client.getPath()).directory, (await second.client.getPath()).directory);
  } finally { await second?.stop(); await first.stop(); }
});
