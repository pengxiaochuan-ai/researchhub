import test from 'node:test';
import assert from 'node:assert/strict';
import {startMethodProcess} from './method-process.mjs';
import {runtimeDependencies} from './dependencies.mjs';
import {methodWorkerSourceDigest} from '../../deploy/method-worker-package.mjs';
import {fileURLToPath} from 'node:url';
test('paired worker is pinned, isolated and rejects unauthenticated calls',async()=>{
 assert.equal(methodWorkerSourceDigest(fileURLToPath(new URL('../../services/research-methods',import.meta.url))),'c4b4d7517a31673383a8e10de1a3b9da0e493aa4db1d70e8338792dfeeb545ef');
 const worker=await startMethodProcess(process.env.RH_EEGLAB_PYTHON||'python3');
 try{
  const url=worker.settings.RESEARCH_METHODS_WORKER_URL;
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal((await fetch(url+'/v1/execute',{method:'POST',body:'{}'})).status,401);
  const Client=runtimeDependencies().load('research-methods/research-method-worker.client','ResearchMethodWorkerClient');
  const client=new Client({url,token:worker.settings.RESEARCH_METHODS_WORKER_TOKEN});
  const reply=await client.execute('handshake',{},'synthetic-1218');
  assert.equal(reply.ok,true);
 }finally{await worker.close();}
});
test('missing worker fails closed',async()=>{
 await assert.rejects(startMethodProcess('/nonexistent/py'),/NOT_READY/);
});
