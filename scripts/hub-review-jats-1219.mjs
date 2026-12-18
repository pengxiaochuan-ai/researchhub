// Execute as ESM via node -e from the active API directory. Only -- apply can write.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const tenantId='rh-kb-local-b0e2af9d-tenant',hubKey='lingshu-xinyu';
export const pinned=Object.freeze({pmcid:'PMC13550132',articleVersion:'PMC13550132.1',
 sha256:'4bd3bddf48a564395e120e2a1ade7a331d21129fbe0f0be810877c1bd9953489',bytes:165689});

export function reviewKey(row,pmcStorageKey){
 assert(row?.pmcid===pinned.pmcid&&row.articleVersion===pinned.articleVersion&&row.rawSha256===pinned.sha256,'JATS_VERSION_MISMATCH');
 assert(row.assetKind==='jats'&&row.sha256===pinned.sha256&&Number(row.byteCount)===pinned.bytes,'JATS_ASSET_MISMATCH');
 const key=pmcStorageKey(tenantId,{...row,byteCount:Number(row.byteCount)});
 assert(key===tenantId+'/hub-pmc/objects/'+pinned.sha256,'JATS_KEY_MISMATCH');
 return key;
}

export async function reconcileReviewJats({authorize,storage,parsePmcReading,payload,results=[],target=pinned}){
 const check=bytes=>{
  assert(Buffer.isBuffer(bytes)&&bytes.length===target.bytes&&createHash('sha256').update(bytes).digest('hex')===target.sha256,'JATS_BYTES_MISMATCH');
  const reading=parsePmcReading(bytes.toString('utf8'),target.pmcid);
  assert(reading.blocks?.length>0,'JATS_NO_BODY');
 };
 let body;
 if(payload!==undefined){
  assert(payload&&typeof payload==='object'&&!Array.isArray(payload)&&Object.keys(payload).length===1&&Object.hasOwn(payload,target.sha256),'JATS_MANIFEST_MISMATCH');
  const encoded=payload[target.sha256];
  assert(typeof encoded==='string'&&encoded.length===4*Math.ceil(target.bytes/3),'JATS_INPUT_LENGTH');
  body=Buffer.from(encoded,'base64');
  assert(body.toString('base64')===encoded,'JATS_ENCODING');
  check(body);
 }
 const key=await authorize();
 const same=async()=>assert.equal(await authorize(),key,'JATS_AUTH_CHANGED');
 const exists=async()=>{
  let bytes;
  try{bytes=await storage.getBuffer(key,target.bytes);}catch(e){if(e.code==='NoSuchKey')return false;throw e;}
  check(bytes);return true;
 };
 const result={...target,status:await exists()?'verified':'missing'};
 results.push(result);
 await same();
 if(!body||result.status==='verified')return results;
 const version=await storage.client.getBucketVersioning(storage.bucket);
 assert(!version.Status,'JATS_VERSIONING_UNSUPPORTED');
 if(await exists()){await same();result.status='verified';return results;}
 await same();
 const res=await storage.client.makeRequestAsync({method:'PUT',bucketName:storage.bucket,objectName:key,
  headers:{'content-type':'application/xml','content-md5':createHash('md5').update(body).digest('base64'),'x-oss-forbid-overwrite':'true'}},body,[200]);
 result.status='written-pending-verification';res.resume();
 assert(await exists(),'JATS_READBACK_MISSING');await same();
 result.status='restored';return results;
}

async function main(){
 let prisma;
 const results=[];
 try{
  assert(process.argv.length===1||process.argv.length===2&&process.argv[1]==='apply','JATS_ARGUMENTS');
  const apply=process.argv[1]==='apply';
  const {readResearchRuntimeConfig}=await import('./server/research-runtime/config.mjs');
  const {runtimeDependencies}=await import('./server/research-runtime/dependencies.mjs');
  const {bindRuntimeTransactions,withDeploymentTransaction}=await import('./server/database/transactions.mjs');
  const {storageSettings,createRuntimeStorage}=await import('./server/research-runtime/storage.mjs');
  const {assertNamedReviewer}=await import('./server/hub-sources/pmc-review-service.mjs');
  const {assertCurrentReviewer}=await import('./server/hub-sources/review-service.mjs');
  const {parsePmcReading}=await import('./server/hub-sources/pmc-reading.mjs');
  const {pmcStorageKey}=await import('./server/research-runtime/pmc-storage.mjs');
  const c=readResearchRuntimeConfig(process.env),settings=storageSettings(process.env);
  const reviewerAccountId=process.env.HUB_SOURCE_REVIEWER_ACCOUNT_ID;
  assert(c.identity.database==='researchhub'&&c.identity.tenantId===tenantId&&c.executionProfile==='standard'&&settings.endpoint.hostname.endsWith('.aliyuncs.com')&&/^[A-Za-z0-9_-]{4,100}$/.test(reviewerAccountId??''),'JATS_TARGET_REJECTED');
  const {load,require}=runtimeDependencies(c.core);
  prisma=new(load('prisma/prisma.service','PrismaService'))();
  await prisma.app.$connect();await prisma.elevated.$connect();
  const env=bindRuntimeTransactions({prisma,expected:c.identity});
  const authorize=()=>withDeploymentTransaction(env,'direct',async db=>{
   const actor=await db.account.findFirst({where:{id:reviewerAccountId,tenantId,status:'active'},select:{id:true,authVersion:true}});
   assert(actor,'JATS_REVIEWER_UNAVAILABLE');
   const principal={tenantId,accountId:actor.id,authVersion:actor.authVersion};
   assertNamedReviewer(principal,tenantId,reviewerAccountId);
   await assertCurrentReviewer({db,principal,tenantId,hubKey});
   const rows=await db.$queryRaw`
    SELECT c.pmcid,v.article_version AS "articleVersion",v.raw_sha256 AS "rawSha256",
           a.asset_kind AS "assetKind",a.local_object_key AS "localObjectKey",a.object_sha256 AS sha256,a.byte_count AS "byteCount"
    FROM rh_source.pmc_candidate c JOIN LATERAL (
     SELECT id,article_version,raw_sha256 FROM rh_source.pmc_candidate_version
      WHERE tenant_id=c.tenant_id AND hub_key=c.hub_key AND candidate_id=c.id
      ORDER BY staged_at DESC,id DESC LIMIT 1
    ) v ON true JOIN rh_source.pmc_asset a ON a.tenant_id=c.tenant_id AND a.hub_key=c.hub_key
     AND a.version_id=v.id AND a.asset_kind='jats' AND a.object_sha256=v.raw_sha256
    WHERE c.tenant_id=${tenantId} AND c.hub_key=${hubKey} AND c.campaign_key='pmc-first-2026-10-31' AND c.pmcid=${pinned.pmcid}
    ORDER BY (a.component_ref='jats') DESC,a.component_ref LIMIT 1`;
   return reviewKey(rows[0],pmcStorageKey);
  },{readOnly:true});
  const storage=createRuntimeStorage({load,require,settings});await storage.onModuleInit();storage.client.retryOptions.disableRetry=true;
  const payload=apply?JSON.parse(fs.readFileSync(0,'utf8')):undefined;
  await reconcileReviewJats({storage,authorize,parsePmcReading,payload,results});
  console.log(JSON.stringify({status:apply?'jats-reconciled':'jats-probed',results,databaseWrites:0,objectWrites:results.filter(r=>r.status==='restored').length}));
 }catch(e){
  console.log(JSON.stringify({status:'stopped',code:/^(JATS_|HUB_SOURCE_)[A-Z_]+$/.test(e.message)?e.message:/^[A-Za-z0-9_]+$/.test(e.code??'')?e.code:'JATS_FAILED',results,automaticRetry:false}));process.exitCode=1;
 }finally{await prisma?.app?.$disconnect();await prisma?.elevated?.$disconnect();}
}
if(import.meta.url.endsWith('/[eval1]'))await main();
