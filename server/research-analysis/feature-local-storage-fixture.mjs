// Optional local-only object-store adapter for the rollback browser scenario.
// It never creates a bucket or touches keys outside this single run.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {coreDependencyRequire} from '../research-runtime/dependencies.mjs';

export async function localFeatureStorage(env) {
 assert.equal(env.S3_ENDPOINT,'http://127.0.0.1:19402');
 const {Client}=coreDependencyRequire()('minio');
 const client=new Client({endPoint:'127.0.0.1',port:19402,useSSL:false,accessKey:env.S3_ACCESS_KEY,
  secretKey:env.S3_SECRET_KEY,region:env.S3_REGION||undefined,pathStyle:true});
 const bucket=env.S3_BUCKET||'aisci-raw',prefix='synthetic-pair/'+randomUUID()+'/';
 assert(await client.bucketExists(bucket));
 const keys=new Map(),counts={uploads:0,reads:0,checks:0,removed:0};
 function resolve(key){
  if(!keys.has(key))keys.set(key,prefix+randomUUID());
  return keys.get(key);
 }
 return {
  storage:{
   statObject(key){counts.checks++;return client.statObject(bucket,resolve(key));},
   async putFile(key,path,type,meta){
    await client.fPutObject(bucket,resolve(key),path,{'Content-Type':type,...meta});
    counts.uploads++;
    return key;
   },
   getStream(key){counts.reads++;return client.getObject(bucket,resolve(key));},
   downloadToFile(key,path){counts.reads++;return client.fGetObject(bucket,resolve(key),path);}
  },
  async close(){
   for(const key of keys.values()){
    assert(key.startsWith(prefix));
    await client.removeObject(bucket,key);
    await assert.rejects(client.statObject(bucket,key),e=>['NoSuchKey','NotFound'].includes(e.code));
    counts.removed++;
   }
   return counts;
  }
 };
}
