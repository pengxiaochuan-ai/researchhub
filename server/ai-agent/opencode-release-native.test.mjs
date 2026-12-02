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

test('native Linux MCP negotiation uses only an offline synthetic stdio server, not PubMed', {timeout:55000},async()=>{
 const {writeFile}=await import('node:fs/promises');
 const paths=await prepareHubWorkspace({root,deploymentId:'hub-release-native',tenantId:'synthetic-stdio',mode:'preflight',provider:{model:'deepseek-v4-pro',baseURL:'http://127.0.0.1:9/v1',apiKey:'not-a-provider-key'},mcp:{}});
 const trace=join(paths.workspace,'synthetic-mcp.jsonl'),program=join(paths.workspace,'synthetic-mcp.mjs');
 await writeFile(program,`import{createInterface}from'node:readline';import{appendFileSync}from'node:fs';const log=process.argv[2];createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);appendFileSync(log,JSON.stringify({method:m.method})+'\\n');if(m.id==null)return;const result=m.method==='initialize'?{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'release-synthetic',version:'1'}}:m.method==='tools/list'?{tools:[{name:'synthetic_echo',description:'offline synthetic test only',inputSchema:{type:'object',properties:{}}}]}:{};process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\\n');});`);
 const config=JSON.parse(readFileSync(paths.configPath,'utf8'));config.mcp={release_synthetic:{type:'local',command:[process.execPath,program,trace],enabled:true,timeout:10000}};await writeFile(paths.configPath,JSON.stringify(config));
 const runtime=await startHubPreflightRuntime({bin,paths});
 try{let row;const deadline=Date.now()+20000;do{row=await runtime.client.json(runtime.client.locationPath('/api/mcp'));if(row.data?.some(x=>x.name==='release_synthetic'&&x.status?.status==='connected'))break;await new Promise(r=>setTimeout(r,100));}while(Date.now()<deadline);assert(row.data?.some(x=>x.name==='release_synthetic'&&x.status?.status==='connected'));const events=readFileSync(trace,'utf8').trim().split('\n').map(JSON.parse);assert(events.some(x=>x.method==='initialize'));assert(events.some(x=>x.method==='tools/list'));assert(!events.some(x=>x.method==='tools/call'));}finally{await runtime.stop();}
});
