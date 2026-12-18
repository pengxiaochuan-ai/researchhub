// Run in the active Hub API working directory with node --input-type=module -e.
// Default is a read-only probe. Only -- apply accepts the pinned JPEG bundle.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const tenantId='rh-kb-local-b0e2af9d-tenant',hubKey='lingshu-xinyu';
const hashes={
 'pmc-PMC13456779':'dbca96470e62a4cb0fc68a933c6360a4be1ade74c4079614d34606a928fd1638',
 'pmc-PMC13485508':'e802214e3e868b3f2800e3d1bd10c2987fcfc21c50672236ab341a5450ab7353'
};
export const approved=[{"recordId":"pmc-PMC13485508","componentRef":"fendo-17-1893429-g001.jpg","sha256":"c71df7fa44e46672f33457f9ead5dd0ea47cfca727f827c66296ab1c86fef5c9","bytes":120218},{"recordId":"pmc-PMC13456779","componentRef":"medi-105-e50081-g001.jpg","sha256":"39ccf005cb91c3d351b7b8eaeb02e7a6bfaa1dac45c0bc46720d0226f2a5006e","bytes":242028},{"recordId":"pmc-PMC13456779","componentRef":"medi-105-e50081-g002.jpg","sha256":"909b65d16430e60c4650de41495a61b6fc4abf35f5df34126ea0b9abcb674b56","bytes":266270},{"recordId":"pmc-PMC13456779","componentRef":"medi-105-e50081-g003.jpg","sha256":"f748ec85445958cbc7494cf0d468058f16ada767f5f3c9f9212f43768728c74d","bytes":224405},{"recordId":"pmc-PMC13456779","componentRef":"medi-105-e50081-g005.jpg","sha256":"6053a6f180eda6f5d5c005f9cfa232ee5b51bdab59dd7e6e9da8cd2fa0e6dbf8","bytes":381112},{"recordId":"pmc-PMC13456779","componentRef":"medi-105-e50081-g006.jpg","sha256":"9c47c25c88592310e2d0aad4b5e3e7b53e8818b40af00a87bc671896cbcfd648","bytes":362742},{"recordId":"pmc-PMC13456779","componentRef":"medi-105-e50081-g008.jpg","sha256":"1700af6a8ada9d8bf74a24337ca47bb304d14e67430a66066d50590d38f4e7d7","bytes":112000},{"recordId":"pmc-PMC13456779","componentRef":"medi-105-e50081-g009.jpg","sha256":"7598e2142226f1e3fdb7b39176d199517293439181f99a1eec86dce78adcc658","bytes":489208},{"recordId":"pmc-PMC13456779","componentRef":"medi-105-e50081-g010.jpg","sha256":"d27aa0a84a69d351efd94ef5ca16bf3a02d715257d796796092bb56a15311614","bytes":443542}];
const digest=b=>createHash('sha256').update(b).digest('hex');
function validate(bytes,r){
 assert(bytes.length===r.bytes&&digest(bytes)===r.sha256&&bytes.slice(0,3).toString('hex')==='ffd8ff','IMAGES_CONTENT_MISMATCH');
}
export async function reconcileImages({storage,authorize,payload,rows=approved,results=[]}){
 const bodies=new Map();
 if(payload!==undefined){
  assert(payload&&Object.keys(payload).length===rows.length,'IMAGES_MANIFEST_MISMATCH');
  for(const r of rows){
   const b=Buffer.from(payload[r.sha256]??'','base64');validate(b,r);
   bodies.set(r.sha256,b);
  }
  const version=await storage.client.getBucketVersioning(storage.bucket);
  assert(!version.Status,'IMAGES_VERSIONING_UNSUPPORTED');
 }
 const get=async(key,r)=>{
  try {validate(await storage.getBuffer(key,r.bytes),r);return true;}
  catch(e){if(e.code==='NoSuchKey')return false;throw e;}
 };
 const pending=[];
 for(const r of rows){
  const key=await authorize(r),exists=await get(key,r);
  const result={...r,status:exists?'verified':'missing'};results.push(result);
  if(!exists&&payload!==undefined)pending.push({key,r,result});
 }
 for(const {key,r,result} of pending){
  assert.equal(await authorize(r),key,'IMAGES_AUTH_CHANGED');
  if(await get(key,r)){result.status='verified';continue;}
  const body=bodies.get(r.sha256);
  const res=await storage.client.makeRequestAsync({method:'PUT',bucketName:storage.bucket,objectName:key,
   headers:{'content-type':'image/jpeg','content-md5':createHash('md5').update(body).digest('base64'),'x-oss-forbid-overwrite':'true'}},body,[200]);
  res.resume();result.status='written-pending-verification';
  assert(await get(key,r),'IMAGES_READBACK_MISSING');
  assert.equal(await authorize(r),key,'IMAGES_AUTH_CHANGED');
  result.status='restored';
 }
 return results;
}
async function main(){
 let prisma;
 const results=[];
 try{
  assert(process.argv.length===1||process.argv.length===2&&process.argv[1]==='apply','IMAGES_ARGUMENTS');
  const apply=process.argv[1]==='apply';
  const {readResearchRuntimeConfig}=await import('./server/research-runtime/config.mjs');
  const {runtimeDependencies}=await import('./server/research-runtime/dependencies.mjs');
  const {bindRuntimeTransactions,withDeploymentTransaction}=await import('./server/database/transactions.mjs');
  const {storageSettings,createRuntimeStorage}=await import('./server/research-runtime/storage.mjs');
  const {getVisiblePmc,getDownloadablePmcAsset}=await import('./server/hub-sources/pmc-visible.mjs');
  const {pmcStorageKey}=await import('./server/research-runtime/pmc-storage.mjs');
  const c=readResearchRuntimeConfig(process.env),settings=storageSettings(process.env);
  assert(c.identity.database==='researchhub'&&c.identity.tenantId===tenantId&&c.executionProfile==='standard'&&settings.endpoint.hostname.endsWith('.aliyuncs.com'),'IMAGES_TARGET_REJECTED');
  const {load,require}=runtimeDependencies(c.core);
  prisma=new(load('prisma/prisma.service','PrismaService'))();
  await prisma.app.$connect();await prisma.elevated.$connect();
  const env=bindRuntimeTransactions({prisma,expected:c.identity});
  const authorize=r=>withDeploymentTransaction(env,'direct',async db=>{
   const scope={db,tenantId,hubKey,recordId:r.recordId};
   let item=await getVisiblePmc(scope);
   if(!item){
    const actor=await db.account.findFirst({where:{id:tenantId.replace(/-tenant$/,'-admin'),tenantId,role:'tenant_admin',isTenantAdmin:true,status:'active'},select:{id:true,authVersion:true,role:true,isTenantAdmin:true}});
    assert(actor,'IMAGES_SCOPE_REJECTED');
    scope.principal={tenantId,accountId:actor.id,...actor};scope.audience='tenant';
    item=await getVisiblePmc(scope);
   }
   assert(item&&item.rawSha256===hashes[r.recordId]&&item.articleVersion===r.recordId.slice(4)+'.1','IMAGES_VERSION_MISMATCH');
   const matched=item.assets.filter(a=>a.assetKind==='image'&&a.sha256===r.sha256&&a.componentRef===r.componentRef);
   assert(matched.length===1,'IMAGES_APPROVAL_MISSING');
   const asset=await getDownloadablePmcAsset({...scope,assetId:matched[0].id});
   assert(asset?.assetKind==='image'&&asset.sha256===r.sha256&&asset.byteCount===r.bytes,'IMAGES_METADATA_MISMATCH');
   return pmcStorageKey(tenantId,asset);
  },{readOnly:true});
  const storage=createRuntimeStorage({load,require,settings});await storage.onModuleInit();storage.client.retryOptions.disableRetry=true;
  const payload=apply?JSON.parse(fs.readFileSync(0,'utf8')):undefined;
  if(apply)assert(payload,'IMAGES_EMPTY_INPUT');
  await reconcileImages({storage,authorize,payload,results});
  console.log(JSON.stringify({status:apply?'images-reconciled':'images-probed',results,databaseWrites:0,objectWrites:results.filter(r=>r.status==='restored').length}));
 }catch(e){
  console.log(JSON.stringify({status:'stopped',code:/^IMAGES_[A-Z_]+$/.test(e.message)?e.message:/^[A-Za-z0-9_]+$/.test(e.code??'')?e.code:'IMAGES_FAILED',results,automaticRetry:false}));process.exitCode=1;
 }finally{await prisma?.app?.$disconnect();await prisma?.elevated?.$disconnect();}
}
if(import.meta.url.endsWith('/[eval1]'))await main();
