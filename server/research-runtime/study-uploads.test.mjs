import test from 'node:test';
import assert from 'node:assert/strict';
import {createLimitedImportReader,contentPrincipal,createRuntimeStudyUploads,studyUploadsAvailable} from './study-uploads.mjs';
import {createResearchDataImports} from '../ai-agent/research-data-imports.mjs';
import {runtimeDependencies} from './dependencies.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const actor={tenantId:'tenant',accountId:'account',authVersion:1,studyGroupId:'sourceGroup',researchProjectId:'sourceProject'};
const target={studyId:'study',studyGroupId:'targetGroup',executionProjectId:'targetProject'};
test('content cannot recover scope for another tenant or requester without a session',async()=>{
 const scope={ids:{tenant:'tenant'}};
 for(const [u,sid] of [[actor,'../unsafe'],[{...actor,tenantId:'another'},'sid'],[{...actor,accountId:null},'sid']]){
  await assert.rejects(contentPrincipal(scope,u,sid),{code:'MEDIA_NOT_FOUND'});
 }
});
test('unverified assembly cannot advertise upload services',async()=>{
 const config={};
 await assert.rejects(createRuntimeStudyUploads({config,foundation:{},env:{}}),/STUDY_MEDIA_CONFIGURATION_REQUIRED/);
 assert.equal(studyUploadsAvailable(config),false);
});
test('limited import reader rechecks the source grant and restores target context on denial',async()=>{
 const restores=[];
 const tx={$queryRawUnsafe:async(sql,...values)=>{
  if(sql.includes('set_config')){restores.push(values);return [];}
  assert.equal(values[4],actor.accountId);
  return ['denied','authorized'].map(id=>({source_session_id:id,source_study_group_id:'sourceGroup',source_research_project_id:'sourceProject'}));
 }};
 const sourceAccess={inTransaction:async(db,u,sid,fn)=>{
  assert.equal(u.researchProjectId,actor.researchProjectId);
  if(sid==='denied')throw Object.assign(Error('denied'),{status:403});
  return fn(db,u);
 }};
 const authority={currentInTx:async(db,u,c,s,options)=>{
  assert.equal(options.capability,'result.read');assert.equal(s.sessionId,'authorized');
  assert.equal(restores.length,2);
  return{allowedSubjectIds:['s'],allowedVisitIds:['v']};
 }};
 const read=createLimitedImportReader({authority,sourceAccess});
 assert.deepEqual(await read(tx,actor,target),{subjectIds:['s'],visitIds:['v']});
 assert.deepEqual(restores,[['targetGroup','targetProject','account'],['targetGroup','targetProject','account']]);
});
test('Study target discovery skips incomplete studies but rechecks actual upload authority on a direct request',async()=>{
 const seen=[];
 const tx={$queryRawUnsafe:async sql=>sql.includes('title')?[{title:'Synthetic'}]:[]};
 const sourceAccess={inTransaction:(db,u,sid,fn)=>fn(db,u)};
 const studies={withResearchStudyTransaction:(u,id,op,fn)=>fn(tx,{...target,studyId:id,executionProjectId:'project-'+id})};
 const authority={currentInTx:async()=>seen.push('grant')};
 const native={targetInTx:async(db,u,c)=>{
  if(c.studyId==='draft')throw Object.assign(Error(),{code:'DATA_IMPORT_PROTOCOL_UNAVAILABLE',status:409});
  return{protocol:{versionNumber:2}};
 }};
 const api=createResearchDataImports({scopeKey:'scope',sourceAccess,studies,native,authority,
  resolveTargetIds:async()=>['draft','study'],
  authorizeIngest:async(db,u,group,project)=>{
   assert.equal(group,target.studyGroupId);assert.equal(project,u.researchProjectId);seen.push(project);
   if(project==='project-other')throw Object.assign(Error('denied'),{status:403});
  }});
 assert.deepEqual(await api.targets(actor,'sid'),{items:[{id:'study',name:'Synthetic',protocolVersion:2}]});
 await assert.rejects(api.prepare(actor,'sid',{studyId:'other',preflightId:'plan',requestKey:'key',preflightVersion:1}),{status:403});
 assert.deepEqual(seen,['project-draft','grant','project-study','grant','project-other']);
});
test('installed core, ffmpeg and EEGLAB assemble all five guarded upload controllers',{skip:!process.env.RH_EEGLAB_PYTHON},async()=>{
 const config={scope:{product:'researchhub',allowedTenantIds:['tenant']}};
 const dir=await mkdtemp(join(tmpdir(),'study-controller-'));
 try{
  const uploads=await createRuntimeStudyUploads({...runtimeDependencies(),config,env:{RH_EEGLAB_PYTHON:process.env.RH_EEGLAB_PYTHON,HUB_MEDIA_CHUNK_DIR:dir},prisma:{withTenantTransaction(){}},foundation:{ids:{tenant:'tenant'}}});
  assert.equal(studyUploadsAvailable(config),true);
  assert.equal(uploads.Controllers.length,5);
  for(const index of [0,2,4]){
   assert.equal(Reflect.getMetadata('requireStudyGroup',uploads.Controllers[index]),true);
   assert.equal(Reflect.getMetadata('requireResearchProject',uploads.Controllers[index]),true);
  }
  for(const [i,method,args] of [[0,'list',['sid',{}]],[2,'targets',['sid','media',{}]],[4,'profileTargets',['sid',{}]]]){
   const controller=new uploads.Controllers[i]();
   await assert.rejects(controller[method]({user:actor,method:'GET',headers:{host:'untrusted'}},...args),e=>e.getStatus()===403);
  }
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('production image and visit uploads support the native XLSX profile reader',async()=>{
 const {readFile}=await import('node:fs/promises');
 const dockerfile=await readFile(new URL('../../deploy/backend.Dockerfile',import.meta.url),'utf8');
 const final=dockerfile.slice(dockerfile.lastIndexOf('\nFROM '));
 assert.match(final,/install -y --no-install-recommends [^\n]*\bunzip\b/);
 assert.match(final,/unzip -v/);
 const {createNativeSubjectProfileAdapter}=await import('../../scripts/subject-profile-native.mjs');
 const {coreLocation}=await import('./dependencies.mjs');
 const {load,require}=runtimeDependencies();
 const XLSX=require('xlsx'),book=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
  ['被试编号','首发年龄','发作次数','家族史','是否服药'],
  ['SYN-001',0,2,'否','否'],['SYN-002',21,1,'是','否'],
 ]),'合成档案');
 const adapter=createNativeSubjectProfileAdapter({load,coreRoot:coreLocation()});
 const v=await adapter.inspect(XLSX.write(book,{bookType:'xlsx',type:'buffer'}),{targetStudyId:'study'});
 assert.equal(v.kind,'ready');
 assert.deepEqual(v.rows.map(r=>r.subjectCode),['SYN-001','SYN-002']);
 assert.ok(Object.values(v.rows[0].values).includes(0));
 assert.ok(Object.values(v.rows[0].values).some(v=>v===false||v==='否'));
});

test('profile inspection rejects Excel formulas even without cached values',async()=>{
 const {createNativeSubjectProfileAdapter}=await import('../../scripts/subject-profile-native.mjs');
 const {coreLocation}=await import('./dependencies.mjs');
 const {load,require}=runtimeDependencies();
 const XLSX=require('xlsx');
 const adapter=createNativeSubjectProfileAdapter({load,coreRoot:coreLocation()});
 for(const cached of [false,true]){
  const book=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([['被试编号','首发年龄','发作次数','家族史'],['SYN-001',21,2,'否']]);
  sheet.C2={t:'n',f:'1+1',v:2};
  XLSX.utils.book_append_sheet(book,sheet,'合成档案');
  let file=XLSX.write(book,{bookType:'xlsx',type:'buffer'});
  if(!cached){
   // openpyxl writes an empty <v> even when no result has been cached.
   const {zipSync,unzipSync,strFromU8,strToU8}=require('fflate');
   const parts=unzipSync(file),path='xl/worksheets/sheet1.xml';
   const xml=strFromU8(parts[path]).replace('<f>1+1</f><v>2</v>','<f>1+1</f><v></v>');
   assert.ok(xml.includes('<f>1+1</f><v></v>'));
   parts[path]=strToU8(xml);
   file=Buffer.from(zipSync(parts));
  }
  await assert.rejects(adapter.inspect(file,{targetStudyId:'study'}),{code:'PROFILE_IMPORT_FORMULA_UNSUPPORTED'});
 }
});
