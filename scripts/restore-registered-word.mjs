
import {readResearchRuntimeConfig} from './server/research-runtime/config.mjs';
import {runtimeDependencies} from './server/research-runtime/dependencies.mjs';
import {bindRuntimeTransactions,withDeploymentTransaction} from './server/database/transactions.mjs';
import {storageSettings,createReadyRuntimeStorage} from './server/research-runtime/storage.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const pin='rh-kb-local-b0e2af9d-tenant|rh-study-645de1e7-52ea-4aa5-b4d7-c46cab722b25|rh-simulation-registration-d0c7b8af-f8b0-459e-ad86-cfc45009db96|2026-11-13T10:59:37.525Z';
const [tenantId,studyId,id]=pin.split('|'),c=readResearchRuntimeConfig(process.env);
assert(process.env.RH_ARCHIVE_REGISTRATION_REF===pin&&c.identity.tenantId===tenantId&&c.identity.database==='researchhub');
const {load,require}=runtimeDependencies(c.core),p=new(load('prisma/prisma.service','PrismaService'))();
const db=bindRuntimeTransactions({prisma:p,expected:c.identity});
const expected='e961a2b57679f1ae9bd40a37bd49c16b268323826b58cc68fef98be208b21bb7';
const jobId='cmwf08c7p00a6luvpqjgxk0iy',fileId='cmwf08vds00a8luvpbmldnpe4',artifactId='rh-formal-report-c7afc9e0-a5d2-4c1a-b8db-7a7bd545131a';
const raw=(await import('node:fs')).readFileSync(0);assert(raw.length===22581&&createHash('sha256').update(raw).digest('hex')===expected);const state={};let phase='lookup';
try{
 const locate=()=>withDeploymentTransaction(db,'direct',async tx=>{
  const r=await tx.auditLog.findFirst({where:{id,tenantId,target:studyId,action:'researchhub.simulation.register'},select:{studyGroupId:true,researchProjectId:true}});
  phase='registration';assert(r?.studyGroupId&&r.researchProjectId);
  const scope={...r,tenantId,artifactId};
  const j=await tx.researchArtifactExportJob.findFirst({where:{...scope,id:jobId,fileId,status:'ready'},select:{artifactVersionId:true}});
  phase='job';assert(j?.artifactVersionId);
  const f=await tx.researchArtifactFile.findFirst({where:{...scope,id:fileId,artifactVersionId:j.artifactVersionId,sha256:expected,sizeBytes:22581n,role:'rendered_export'},select:{storageKey:true}});
  phase='file';assert(f&&f.storageKey.startsWith([tenantId,'research-artifacts',r.researchProjectId,artifactId,'v1',''].join('/'))&&!f.storageKey.includes('..'));
  return f.storageKey;
 },{readOnly:true});
 const key=await locate();phase='storage';state.registrationAndFile=true;
 const store=await createReadyRuntimeStorage({load,require,settings:storageSettings(process.env)});
 const endpoint=storageSettings(process.env).endpoint;
 assert(endpoint.protocol==='https:'&&endpoint.hostname.endsWith('.aliyuncs.com'));
 phase='check-missing';
 try{await store.client.statObject(store.bucket,key);throw Error('exists')}catch(e){assert(['NotFound','NoSuchKey'].includes(e.code))}
 try{await store.getBuffer(key,22581);throw Error('exists')}catch(e){assert.equal(e.code,'NoSuchKey')}
 phase='versioning';
 const versioning=await store.client.getBucketVersioning(store.bucket);
 assert(!versioning.Status);
 assert.equal(key,await locate());
 const headers={'content-type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'content-md5':createHash('md5').update(raw).digest('base64'),'x-oss-forbid-overwrite':'true','if-none-match':'*',
  'x-amz-meta-sha256':expected,'x-amz-meta-artifactid':artifactId,'x-amz-meta-versionno':'1'};
 phase='conditional-create';
 const res=await store.client.makeRequestAsync({method:'PUT',bucketName:store.bucket,objectName:key,headers},raw,[200]);
 res.resume();
 phase='reread';
 const bytes=await store.getBuffer(key,22581);
 assert(bytes.equals(raw)&&key===await locate());
 console.log(JSON.stringify({status:'word-original-restored',bytes:bytes.length,sha256:expected,forbidOverwrite:true}));
}catch(e){console.log(JSON.stringify({status:'stopped',phase,code:['AccessDenied','InvalidArgument','FileAlreadyExists','PreconditionFailed','InvalidRequest','SignatureDoesNotMatch','NoSuchKey','NotImplemented'].includes(e.code)?e.code:'rejected',http:e.statusCode,automaticRetry:false}));process.exitCode=1}
finally{await p.app.$disconnect();await p.elevated.$disconnect()}
