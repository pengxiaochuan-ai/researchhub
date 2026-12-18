import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {approved,reconcileImages} from './hub-approved-images-1219.mjs';
const raw=Buffer.from([255,216,255,216]),sha256=createHash('sha256').update(raw).digest('hex');
function fixture(){
 const objects=new Map(),writes=[];
 const storage={bucket:'approved',client:{
  getBucketVersioning:async()=>({}),
  makeRequestAsync:async({objectName,headers},body)=>{
   assert.equal(headers['x-oss-forbid-overwrite'],'true');assert(!objects.has(objectName));
   writes.push(objectName);objects.set(objectName,body);return {resume(){}};
  },
 },getBuffer:async key=>{
  if(!objects.has(key))throw Object.assign(Error(),{code:'NoSuchKey'});
  return objects.get(key);
 }};
 const rows=[{sha256,bytes:raw.length}],payload={[sha256]:raw.toString('base64')};
 const authorize=async r=>'approved/'+r.sha256;
 return {storage,objects,writes,rows,payload,authorize};
}
test('manifest uniquely pins nine JPEGs from the two authorized papers',()=>{
 assert.equal(new Set(approved.map(r=>r.sha256)).size,9);
 assert.equal(approved.length,9);assert.equal(approved.reduce((sum,r)=>sum+r.bytes,0),2641525);
 assert(approved.every(r=>['pmc-PMC13485508','pmc-PMC13456779'].includes(r.recordId)&&r.componentRef.endsWith('.jpg')));
});
test('read-only probe, checked write and idempotent rerun',async()=>{
 const f=fixture();
 const probe=await reconcileImages({...f,payload:undefined});
 assert.equal(probe[0].status,'missing');assert.equal(f.writes.length,0);
 assert.equal((await reconcileImages(f))[0].status,'restored');
 assert.equal((await reconcileImages(f))[0].status,'verified');
 assert.equal(f.writes.length,1);
});
test('mismatch, non-missing storage error and withdrawal do not permit a write',async()=>{
 const f=fixture();
 await assert.rejects(reconcileImages({...f,payload:{[sha256]:'broken'}}),/CONTENT_MISMATCH/);
 f.objects.set('approved/'+sha256,Buffer.from('wrong'));
 await assert.rejects(reconcileImages(f),/CONTENT_MISMATCH/);
 f.objects.clear();
 let n=0;await assert.rejects(reconcileImages({...f,authorize:async()=>++n===1?'original':'withdrawn'}),/AUTH_CHANGED/);
 f.storage.getBuffer=async()=>{throw Error('access denied');};
 await assert.rejects(reconcileImages(f),/access denied/);
 assert.equal(f.writes.length,0);
});
