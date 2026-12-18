import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parsePmcReading} from '../server/hub-sources/pmc-reading.mjs';
import {pmcStorageKey} from '../server/research-runtime/pmc-storage.mjs';
import {pinned,reviewKey,reconcileReviewJats} from './hub-review-jats-1219.mjs';

const raw=Buffer.from('<article><front><article-meta><article-id pub-id-type="pmcid">PMC1</article-id></article-meta></front><body><sec><title>测试</title><p>合成原文</p></sec></body></article>');
const digest=b=>createHash('sha256').update(b).digest('hex');
function setup(){
 const target={pmcid:'PMC1',articleVersion:'PMC1.1',bytes:raw.length,sha256:digest(raw)};
 const writes=[],objects=new Map(),key='synthetic/key';
 const storage={bucket:'synthetic',client:{
  getBucketVersioning:async()=>({}),
  makeRequestAsync:async({method,bucketName,objectName,headers},bytes,codes)=>{
   assert.equal(method,'PUT');assert.equal(bucketName,'synthetic');assert.equal(objectName,key);
   assert.equal(headers['x-oss-forbid-overwrite'],'true');assert.equal(headers['content-type'],'application/xml');
   assert.equal(headers['content-md5'],createHash('md5').update(raw).digest('base64'));assert.deepEqual(codes,[200]);
   assert(!objects.has(key));writes.push(bytes);objects.set(key,bytes);return{resume(){}};
  },
 },getBuffer:async name=>{if(!objects.has(name))throw Object.assign(Error('missing'),{code:'NoSuchKey'});return objects.get(name);}};
 return {storage,target,authorize:async()=>key,payload:{[target.sha256]:raw.toString('base64')},parsePmcReading,writes,objects,key};
}
test('review JATS is pinned to one exact current asset and hash',()=>{
 assert.equal(pinned.pmcid,'PMC13550132');assert.equal(pinned.bytes,165689);
 assert.equal(pinned.sha256,'4bd3bddf48a564395e120e2a1ade7a331d21129fbe0f0be810877c1bd9953489');
 const row={...pinned,assetKind:'jats',localObjectKey:'objects/'+pinned.sha256,rawSha256:pinned.sha256,byteCount:BigInt(pinned.bytes)};
 assert.equal(reviewKey(row,pmcStorageKey),'rh-kb-local-b0e2af9d-tenant/hub-pmc/objects/'+pinned.sha256);
 for(const change of [{pmcid:'PMC2'},{articleVersion:'PMC13550132.2'},{assetKind:'image'},{byteCount:1},{sha256:'a'.repeat(64)},{rawSha256:'b'.repeat(64)},{localObjectKey:'another'}])
  assert.throws(()=>reviewKey({...row,...change},pmcStorageKey));
 assert.throws(()=>reviewKey(undefined,pmcStorageKey));
});
test('probe never writes; explicit verified restoration and second apply are idempotent',async()=>{
 const f=setup();
 assert.equal((await reconcileReviewJats({...f,payload:undefined}))[0].status,'missing');assert.equal(f.writes.length,0);
 assert.equal((await reconcileReviewJats(f))[0].status,'restored');
 assert.equal((await reconcileReviewJats(f))[0].status,'verified');assert.equal(f.writes.length,1);
});
test('refuse altered bytes, wrong PMC, extra input, versioned buckets and revoked authorization',async()=>{
 const f=setup();
 for(const payload of [null,{},[],{...f.payload,extra:'x'},{[f.target.sha256]:Buffer.alloc(raw.length).toString('base64')}])
  await assert.rejects(reconcileReviewJats({...f,payload}));
 await assert.rejects(reconcileReviewJats({...f,target:{...f.target,pmcid:'PMC2'}}),/READING_INVALID/);
 let count=0;
 await assert.rejects(reconcileReviewJats({...f,authorize:async()=>++count===3?'changed':f.key}),/AUTH_CHANGED/);
 f.storage.client.getBucketVersioning=async()=>({Status:'Enabled'});
 await assert.rejects(reconcileReviewJats(f),/VERSIONING_UNSUPPORTED/);
 f.objects.set(f.key,Buffer.from('existing unrelated object'));
 await assert.rejects(reconcileReviewJats(f),/BYTES_MISMATCH/);
 f.storage.getBuffer=async()=>{throw Object.assign(Error('access denied'),{code:'AccessDenied'});};
 await assert.rejects(reconcileReviewJats(f),/access denied/);assert.equal(f.writes.length,0);
});
test('readback failure stops with unverified status and never repeats the PUT',async()=>{
 const f=setup(),results=[];
 f.storage.getBuffer=async()=>{throw Object.assign(Error('missing'),{code:'NoSuchKey'});};
 await assert.rejects(reconcileReviewJats({...f,results}),/READBACK_MISSING/);
 assert.equal(results[0].status,'written-pending-verification');assert.equal(f.writes.length,1);
});
