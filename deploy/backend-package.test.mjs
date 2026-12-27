import test from'node:test';import assert from'node:assert/strict';import{nativePrismaSchema}from'./backend-package.mjs';
test('Linux package adapts only the private generator target, preserving database model semantics',()=>{
 const source='generator client {\n provider = "prisma-client-js"\n binaryTargets = ["windows","darwin-arm64"]\n}\ndatasource db { provider = "postgresql" }\nmodel Synthetic { id String @id }';
 const result=nativePrismaSchema(source);assert(result.includes('binaryTargets = ["native"]'));assert.equal(result.replace('binaryTargets = ["native"]','binaryTargets = ["windows","darwin-arm64"]'),source);
 assert.throws(()=>nativePrismaSchema('model Synthetic {id String @id}'),/BACKEND_PRISMA_GENERATOR_REJECTED/);
 assert.throws(()=>nativePrismaSchema(source+source),/BACKEND_PRISMA_GENERATOR_REJECTED/);
});
import{mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync}from'node:fs';import{join}from'node:path';import{tmpdir}from'node:os';import{createHash}from'node:crypto';import{sealCoreBundle}from'./core-bundle.mjs';
import{refreshBackendHub}from'./backend-package.mjs';
test('fresh Git Hub replaces old package code while the approved core remains byte-identical',()=>{
 const root=mkdtempSync(join(tmpdir(),'hub-refresh-'));const context=join(root,'context'),source=join(root,'source');const save=(p,t)=>{mkdirSync(join(p,'..'),{recursive:true});writeFileSync(p,t);};
 try{
  for(const p of ['package.json','tsconfig.json','src/core.ts','prisma/schema.prisma'])save(join(context,'core',p),p==='package.json'?'{"dependencies":{"nodemailer":"1.0.0"}}':'sealed');
  const core=sealCoreBundle(join(context,'core'));save(join(context,'hub/server/old.mjs'),'old stale source');
  const hubFiles=[{path:'server/old.mjs',sha256:createHash('sha256').update('old stale source').digest('hex')}];
  save(join(context,'release.json'),JSON.stringify({schemaVersion:1,kind:'researchhub-private-backend',coreDigest:core.digest,hubFiles,hubDigest:createHash('sha256').update(JSON.stringify(hubFiles)).digest('hex')}));
  for(const dir of ['server','src','scripts','integrations','skill','deploy'])mkdirSync(join(source,dir),{recursive:true});
  save(join(source,'deploy/backend-runtime-exclusions.json'),JSON.stringify({schema:'hub-manual-tools-not-runtime.v1',paths:['scripts/manual-setup.mjs','server/manual-only.sql']}));save(join(source,'scripts/manual-setup.mjs'),'CREATE TABLE manual_only(id text)');save(join(source,'server/manual-only.sql'),'CREATE TABLE manual_only(id text)');
  save(join(source,'package.json'),'{"dependencies":{"nodemailer":"1.0.0"}}');save(join(source,'server/new.mjs'),'new current Git code');save(join(source,'deploy/backend.Dockerfile'),'FROM fixture');
  const resources=['pages/h01/src/china.json','docs/reference/china-administrative-divisions/mca-2024.html','docs/reference/city-map-2026-11-10/manifest.json',...['Q74881-2548806680','Q956-2565775546','Q8686-2554225580'].map(id=>'docs/reference/city-map-2026-11-10/wikidata/'+id+'.json')];
  for(const p of resources)save(join(source,p),'approved geographic resource');
  const knowledgeFiles=['parser.py','embedding.py','run.py','verify_model.py','parser.Dockerfile','embedding.Dockerfile','dependencies.json','model.json','source-manifest.json'];for(const name of knowledgeFiles)save(join(source,'services/knowledge',name),'owned '+name);save(join(source,'services/knowledge/secret.env'),'excluded');save(join(source,'services/elsewhere.py'),'excluded');
  const result=refreshBackendHub({context,source,sourceGit:'a'.repeat(40)});
  for(const p of ['scripts/manual-setup.mjs','server/manual-only.sql']){assert(existsSync(join(source,p)));assert(!existsSync(join(context,'hub',p)));assert(!result.hubFiles.some(x=>x.path===p));}
  assert.equal(result.coreDigest,core.digest);assert.equal(result.sourceGit,'a'.repeat(40));assert.equal(readFileSync(join(context,'hub/server/new.mjs'),'utf8'),'new current Git code');assert.equal(existsSync(join(context,'hub/server/old.mjs')),false);assert.notEqual(result.hubDigest,createHash('sha256').update(JSON.stringify(hubFiles)).digest('hex'));
  for(const name of knowledgeFiles){assert.equal(readFileSync(join(context,'hub/services/knowledge',name),'utf8'),'owned '+name);assert(result.hubFiles.some(x=>x.path==='services/knowledge/'+name));}assert.equal(existsSync(join(context,'hub/services/knowledge/secret.env')),false);assert.equal(existsSync(join(context,'hub/services/elsewhere.py')),false);
  rmSync(join(source,resources[1]));const again=refreshBackendHub({context,source,sourceGit:'b'.repeat(40)});assert.equal(again.coreDigest,core.digest);assert.equal(readFileSync(join(context,'hub',resources[1]),'utf8'),'approved geographic resource');
  save(join(source,'package.json'),'{"dependencies":{"nodemailer":"2.0.0"}}');assert.throws(()=>refreshBackendHub({context,source,sourceGit:'c'.repeat(40)}),/BACKEND_CORE_DEPENDENCY_REAPPROVAL_REQUIRED/);save(join(source,'package.json'),'{"dependencies":{"nodemailer":"1.0.0"}}');
  writeFileSync(join(context,'core/src/core.ts'),'tampered');assert.throws(()=>refreshBackendHub({context,source,sourceGit:'c'.repeat(40)}),/CORE_CONTENT_MISMATCH/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

import{assertRuntimeEntrypoint}from'./backend-package.mjs';
test('runtime packaging cannot exclude a dependency reached by the official entry',()=>{
 const root=mkdtempSync(join(tmpdir(),'hub-runtime-import-'));try{mkdirSync(join(root,'server/research-runtime'),{recursive:true});writeFileSync(join(root,'server/research-runtime/start.mjs'),"import './required.mjs';");assert.throws(()=>assertRuntimeEntrypoint(root),/BACKEND_RUNTIME_DEPENDENCY_MISSING/);writeFileSync(join(root,'server/research-runtime/required.mjs'),'export const ready=true;');assert.equal(assertRuntimeEntrypoint(root),2);}finally{rmSync(root,{recursive:true,force:true});}
});

import {statSync,symlinkSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {loadSkillCatalog,SKILL_DEFINITIONS} from '../server/ai-agent/skill-catalog.mjs';

// Load an isolated fixture repository. The production module must never take a
// caller-supplied policy path or accept a self-declared "already adapted" flag.
async function approvedFixture(root){
 const core=join(root,'source-core');
 const save=(file,bytes)=>{const path=join(root,file);mkdirSync(join(path,'..'),{recursive:true});writeFileSync(path,bytes);};
  for(const name of ['backend-package.mjs','core-bundle.mjs','knowledge-admin-adaptation.mjs']){
   save('deploy/'+name,readFileSync(new URL(name,import.meta.url)));
  }
  save('deploy/backend.Dockerfile','FROM fixture');
  const pkg=JSON.stringify({dependencies:{nodemailer:'1.2.3'}});
  save('package.json',pkg);save('source-core/package.json',pkg);
  for(const name of ['tsconfig.json','package-lock.json','prisma/schema.prisma','prisma/runtime-adaptations/knowledge-admin.json',
   'src/common/guards/study-group.guard.ts','src/common/hub-knowledge-admin.ts','vendor/approved.tgz']){
   save('source-core/'+name,'approved:'+name);
  }
  const approved=sealCoreBundle(core);
  save('deploy/release-policy.json',JSON.stringify({schema:'researchhub-release-policy.v1',coreDigest:approved.digest}));
  save('source-core/node_modules/development-only.js','exclude');
  for(const name of ['pages/h01/src/china.json','docs/reference/china-administrative-divisions/mca-2024.html',
   'docs/reference/city-map-2026-11-10/manifest.json',...['Q74881-2548806680','Q956-2565775546','Q8686-2554225580'].map(id=>'docs/reference/city-map-2026-11-10/wikidata/'+id+'.json')])save(name,'fixture');
  const {prepareBackendPackage,verifyBackendPackage}=await import(pathToFileURL(join(root,'deploy/backend-package.mjs')));
  const build=(name,expectedDigest=approved.digest,source=core)=>prepareBackendPackage({core:source,expectedDigest,output:join(root,name)});
  return {save,core,pkg,approved,build,verifyBackendPackage};
}

test('only the pinned final core can bypass raw transformations; a copied core remains fully sealed',async()=>{
 const root=mkdtempSync(join(tmpdir(),'hub-approved-'));
 try{
  const {save,core,pkg,approved,build,verifyBackendPackage}=await approvedFixture(root);
  const release=build('package');
  assert.equal(release.coreDigest,approved.digest);
  assert.deepEqual(release.adaptations,[]);
  assert.deepEqual(verifyBackendPackage(join(root,'package')),release);
  for(const name of ['core-manifest.json',...approved.files.map(item=>item.path)]){
   assert.deepEqual(readFileSync(join(root,'package/core',name)),readFileSync(join(core,name)));
  }
  assert(!existsSync(join(root,'package/core/node_modules')));
  assert(!existsSync(join(root,'package/build.npmrc')));
  assert.throws(()=>build('package'),/BACKEND_OUTPUT_REJECTED/);
  assert.throws(()=>build('wrong-digest','a'.repeat(64)),/CORE_MANIFEST_MISMATCH/);
  symlinkSync(core,join(root,'linked'),'dir');
  assert.throws(()=>build('wrong-root',approved.digest,join(root,'linked')),/CORE_SYMLINK_REJECTED/);
  save('package.json','{"dependencies":{"nodemailer":"other"}}');
  assert.throws(()=>build('changed-dependency'),/BACKEND_CORE_DEPENDENCY_REAPPROVAL_REQUIRED/);
  save('package.json',pkg);
  save('source-core/src/common/guards/study-group.guard.ts','unexpected change');
  assert.throws(()=>build('modified'),/CORE_CONTENT_MISMATCH/);
  const other=sealCoreBundle(core);
  assert.throws(()=>build('re-sealed',other.digest),/CORE_KNOWLEDGE_ADAPTATION_DRIFT/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('fresh and refreshed backend include only the exact read-only monitoring snapshot resource',async()=>{
 const root=mkdtempSync(join(tmpdir(),'hub-monitor-')),context=join(root,'package');
 const key='doubao-medical-literature-monitoring',dir='skill/'+key;
 const definition=SKILL_DEFINITIONS.find(s=>s.key===key);
 const read=async source=>(await loadSkillCatalog(source,[definition])).skills[0];
 const asset=dir+'/scripts/render_overview_whiteboard.py';
 try{
  const {save,build,verifyBackendPackage}=await approvedFixture(root);
  const original=await read(new URL('../',import.meta.url));
  assert.equal(original.snapshotHash,'566de34e7e591a6e3e42eb50db64fd2ee72f70d80dc9c12de2f849e2feb776ae');
  for(const r of original.resources){
   const path=dir+'/'+r.path;
   save(path,readFileSync(new URL('../'+path,import.meta.url)));
  }
  save('deploy/backend.Dockerfile',readFileSync(new URL('./backend.Dockerfile',import.meta.url)));
  save(dir+'/scripts/extra.py','not part of the approved snapshot');
  save('skill/other/scripts/render_overview_whiteboard.py',readFileSync(join(root,asset)));
  const check=async release=>{
   assert.deepEqual(verifyBackendPackage(context),release);
   assert.deepEqual(release.hubFiles.filter(f=>f.path.startsWith('skill/')&&f.path.endsWith('.py')),
    [{path:asset,sha256:'acf8d2071ed147abda95a60f1b89bd4733c17e3cb587eb296b516444ff6e5444'}]);
   assert.equal(statSync(join(context,'hub',asset)).mode&0o777,0o400);
   const packaged=await read(join(context,'hub'));
   assert.deepEqual(packaged.resources,original.resources);
   assert.equal(packaged.snapshotHash,original.snapshotHash);
   assert.match(readFileSync(join(context,'Dockerfile'),'utf8'),/COPY --chown=node:node hub \.\/hub/);
   assert.doesNotMatch(readFileSync(join(context,'.dockerignore'),'utf8'),/skill|\*\.py|\*\.md/i);
  };
  await check(build('package'));
  const refresh=()=>refreshBackendHub({context,source:root,sourceGit:'d'.repeat(40)});
  rmSync(join(root,'docs/reference/china-administrative-divisions/mca-2024.html'));
  await check(refresh());
  save(asset,'unexpected revision');
  assert.throws(()=>build('unapproved'),/BACKEND_MONITOR_RESOURCE_MISMATCH/);
  assert.throws(refresh,/BACKEND_MONITOR_RESOURCE_MISMATCH/);
  rmSync(join(root,asset));
  assert.throws(()=>build('missing'),/BACKEND_MONITOR_RESOURCE_REQUIRED/);
  assert.throws(refresh,/BACKEND_MONITOR_RESOURCE_REQUIRED/);
  symlinkSync(join(root,'skill/other/scripts/render_overview_whiteboard.py'),join(root,asset));
  assert.throws(refresh,/BACKEND_CODE_SYMLINK_REJECTED/);
  verifyBackendPackage(context);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('translation keeps its approved read-only resource alongside monitoring, before and after refresh',async()=>{
 const root=mkdtempSync(join(tmpdir(),'hub-translation-')),context=join(root,'package');
 const dir='skill/doubao-medical-literature-translation',asset=dir+'/scripts/validate_translation_fidelity.py';
 const monitor='skill/doubao-medical-literature-monitoring/scripts/render_overview_whiteboard.py';
 const definitions=SKILL_DEFINITIONS.filter(s=>'skill/'+s.key===dir||monitor.startsWith('skill/'+s.key+'/'));
 const read=async source=>(await loadSkillCatalog(source,definitions)).skills;
 try{
  const {save,build,verifyBackendPackage}=await approvedFixture(root);
  const original=await read(new URL('../',import.meta.url));
  assert.equal(original.length,2);
  const translation=original.find(s=>'skill/'+s.key===dir);
  assert.equal(translation.resources.length,11);
  assert.equal(translation.snapshotHash,'2c6ef3c91eefe67185cf8b67277224242188f89275ad3bb12cf1fd71217ab01b');
  for(const skill of original)for(const r of skill.resources){
   const path=skill.sourcePath+'/'+r.path;
   save(path,readFileSync(new URL('../'+path,import.meta.url)));
  }
  const other='skill/other/scripts/validate_translation_fidelity.py';
  save(other,readFileSync(join(root,asset)));
  save(dir+'/scripts/extra.py','not approved');
  const check=async release=>{
   assert.deepEqual(verifyBackendPackage(context),release);
   assert.deepEqual(release.hubFiles.filter(f=>f.path.startsWith('skill/')&&f.path.endsWith('.py')),[
    {path:monitor,sha256:'acf8d2071ed147abda95a60f1b89bd4733c17e3cb587eb296b516444ff6e5444'},
    {path:asset,sha256:'093251dee49dd28fa5d37e5f8c9262b0a50f40c3f0ac35db5ea30d0d5c56d4c5'}
   ]);
   assert.equal(statSync(join(context,'hub',asset)).mode&0o777,0o400);
   assert.deepEqual(await read(join(context,'hub')),original);
  };
  await check(build('package'));
  const refresh=()=>refreshBackendHub({context,source:root,sourceGit:'a'.repeat(40)});
  await check(refresh());
  for(const [name,pattern,change] of [
   ['tampered',/BACKEND_TRANSLATION_RESOURCE_MISMATCH/,()=>save(asset,'unexpected revision')],
   ['missing',/BACKEND_TRANSLATION_RESOURCE_REQUIRED/,()=>rmSync(join(root,asset))],
   ['symlink',/BACKEND_CODE_SYMLINK_REJECTED/,()=>symlinkSync(join(root,other),join(root,asset))]
  ]){
   change();
   assert.throws(()=>build(name),pattern);
   assert.throws(refresh,pattern);
   verifyBackendPackage(context);
  }
 }finally{rmSync(root,{recursive:true,force:true});}
});
