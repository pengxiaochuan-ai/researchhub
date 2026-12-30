"""One registered synthetic Word delivery. Return only status, never keys or file contents."""
import json,re,subprocess,sys
NODE=r"""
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
const state={};let phase='lookup';
try{
 const key=await withDeploymentTransaction(db,'direct',async tx=>{
  const r=await tx.auditLog.findFirst({where:{id,tenantId,target:studyId,action:'researchhub.simulation.register'},select:{studyGroupId:true,researchProjectId:true}});
  phase='registration';assert(r?.studyGroupId&&r.researchProjectId);
  const scope={...r,tenantId,artifactId};
  const j=await tx.researchArtifactExportJob.findFirst({where:{...scope,id:jobId,fileId,status:'ready'},select:{artifactVersionId:true}});
  phase='job';assert(j?.artifactVersionId);
  const f=await tx.researchArtifactFile.findFirst({where:{...scope,id:fileId,artifactVersionId:j.artifactVersionId,sha256:expected,sizeBytes:22581n,role:'rendered_export'},select:{storageKey:true}});
  phase='file';assert(f&&f.storageKey.startsWith([tenantId,'research-artifacts',r.researchProjectId,artifactId,'v1',''].join('/'))&&!f.storageKey.includes('..'));
  return f.storageKey;
 },{readOnly:true});
 phase='storage';state.registrationAndFile=true;
 const store=await createReadyRuntimeStorage({load,require,settings:storageSettings(process.env)});
 const code=e=>['NoSuchKey','NotFound','NoSuchObject','AccessDenied','NoSuchBucket','SlowDown','ETIMEDOUT'].includes(e?.code)?e.code:'unavailable';
 try{const obj=await store.client.statObject(store.bucket,key);state.head=obj.size===22581?'size-match':'size-mismatch';}catch(e){state.head=code(e)}
 try{const data=await store.getBuffer(key,22581);state.read=createHash('sha256').update(data).digest('hex')===expected?'digest-match':'mismatch'}catch(e){state.read=code(e)}
 try{const v=await store.client.getBucketVersioning(store.bucket);state.versioning=['Enabled','Suspended'].includes(v?.Status)?v.Status:v?.Status?'unknown':'off'}catch(e){state.versioning=code(e)}
 try{
 const history=await store.client.listObjectsQuery(store.bucket,key,'',{Delimiter:'',MaxKeys:10,IncludeVersion:true});
 const rows=history.objects.filter(x=>x.name===key);
 state.history={other:history.objects.length!==rows.length,truncated:Boolean(history.isTruncated),matches:rows.length,markers:rows.filter(r=>r.isDeleteMarker).length,latestMarker:rows.some(r=>r.isDeleteMarker&&String(r.isLatest)==='true')};
 const docs=rows.filter(x=>!x.isDeleteMarker&&Number(x.size)===22581);
 if(docs.length===1&&docs[0].versionId){
 const stream=await store.client.getObject(store.bucket,key,{versionId:docs[0].versionId});
 const h=createHash('sha256');let n=0;
 for await(const b of stream){n+=b.length;assert(n<=22581);h.update(b)}
 state.history.sameOriginal=n===22581&&h.digest('hex')===expected
 }
 }catch(e){state.history=code(e)}
 console.log(JSON.stringify(state));
}catch{console.log(JSON.stringify({error:phase}))}finally{await p.app.$disconnect();await p.elevated.$disconnect()}
"""
if __name__=='__main__':
    ids=subprocess.check_output(['docker','ps','-q','--filter','label=com.docker.compose.project=researchhub-backend','--filter','label=com.docker.compose.service=researchhub-api'],universal_newlines=True).splitlines()
    if len(ids)!=1 or not re.fullmatch('[0-9a-f]{12,64}',ids[0]):sys.exit('API_UNVERIFIED')
    p=subprocess.run(['docker','exec','-i',ids[0],'node','--input-type=module','-'],input=NODE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,universal_newlines=True,timeout=42)
    if p.returncode:sys.exit('FILE_CHECK_INCOMPLETE')
    out=json.loads(p.stdout.splitlines()[-1])
    if out.get('error') in ('lookup','registration','job','file','storage'):sys.exit('FILE_CHECK_INCOMPLETE_'+out['error'])
    if set(out)!={'registrationAndFile','head','read','versioning','history'}:sys.exit('OUTPUT_REJECTED')
    print('ARCHIVE_FILE_CHECK',json.dumps(out))
