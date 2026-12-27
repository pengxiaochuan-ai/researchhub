import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync,rmSync,lstatSync} from 'node:fs';
import {resolve,join,dirname,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {verifyCoreBundle,sealCoreBundle} from './core-bundle.mjs';
import {createHash} from 'node:crypto';
import {applyKnowledgeAdminAdaptation} from './knowledge-admin-adaptation.mjs';

const repository=fileURLToPath(new URL('../',import.meta.url));
function save(path,bytes,mode=0o600){mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes,{mode});}
function codeInventory(root,sub=''){
 const files=[];
 for(const entry of readdirSync(join(root,sub),{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
  if(entry.name==='node_modules')continue;
  const path=sub?sub+'/'+entry.name:entry.name;
  if(entry.isSymbolicLink())throw Error('BACKEND_CODE_SYMLINK_REJECTED');
  if(entry.isDirectory())files.push(...codeInventory(root,path));else files.push({path,sha256:createHash('sha256').update(readFileSync(join(root,path))).digest('hex')});
 }
 return files;
}
export function assertRuntimeEntrypoint(hub){
 const entry=join(hub,'server/research-runtime/start.mjs');if(!existsSync(entry))return; // Small package-contract fixtures have no runtime entry.
 const pending=[entry],seen=new Set(),base=resolve(hub)+'/';
 while(pending.length){const path=pending.pop();if(seen.has(path))continue;seen.add(path);
  const code=readFileSync(path,'utf8');
  const literals=code.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g);
  for(const match of literals){const target=resolve(dirname(path),match[1]);if(!target.startsWith(base))continue;if(!existsSync(target))throw Error('BACKEND_RUNTIME_DEPENDENCY_MISSING');if(/\.(?:mjs|js|ts)$/.test(target))pending.push(target);}
 }
 return seen.size;
}
export function verifyBackendPackage(root){
 const release=JSON.parse(readFileSync(join(root,'release.json')));verifyCoreBundle(join(root,'core'),release.coreDigest);
 assertRuntimeEntrypoint(join(root,'hub'));
 const files=codeInventory(join(root,'hub'));
 if(JSON.stringify(files)!==JSON.stringify(release.hubFiles)||createHash('sha256').update(JSON.stringify(files)).digest('hex')!==release.hubDigest)throw Error('BACKEND_CONTENT_MISMATCH');return release;
}
export function nativePrismaSchema(source){
 const blocks=[...source.matchAll(/generator\s+client\s*\{[^}]*\}/g)];
 if(blocks.length!==1)throw Error('BACKEND_PRISMA_GENERATOR_REJECTED');
 const original=blocks[0][0],targets=original.match(/\bbinaryTargets\s*=\s*\[[^\]]*\]/g);
 if(targets?.length!==1)throw Error('BACKEND_PRISMA_GENERATOR_REJECTED');
 return source.replace(original,original.replace(targets[0],'binaryTargets = ["native"]'));
}
export function runtimeExclusions(root){
 const path=join(root,'deploy/backend-runtime-exclusions.json');if(!existsSync(path))return new Set();
 const value=JSON.parse(readFileSync(path,'utf8'));if(value.schema!=='hub-manual-tools-not-runtime.v1'||!Array.isArray(value.paths)||value.paths.some(p=>typeof p!=='string'||!p.startsWith('server/')&&!p.startsWith('scripts/')&&!p.startsWith('deploy/')||p.split('/').includes('..')))throw Error('BACKEND_RUNTIME_EXCLUSIONS_INVALID');
 return new Set(value.paths);
}
function copyPlatformTools(root,hub){
 if(!existsSync(join(root,'server/platform/gateway.mjs')))return;
 for(const file of ['platform-identity.mjs','platform-operator.mjs','provider-reconcile.mjs']){
  const path=join(root,'ops',file);
  if(!lstatSync(path).isFile())throw Error('PLATFORM_CLI_REQUIRED');
  save(join(hub,'ops',file),readFileSync(path));
 }
}
function copyCode(source,target,root=repository,excluded=runtimeExclusions(root)){
 for(const entry of readdirSync(source,{withFileTypes:true})){
  if(['node_modules','.tmp','.git','evidence','fixtures','__pycache__'].includes(entry.name))continue;
  const path=join(source,entry.name),destination=join(target,entry.name);
  if(excluded.has(relative(root,path)))continue;
  if(entry.isSymbolicLink())throw new Error('BACKEND_CODE_SYMLINK_REJECTED');
  if(entry.isDirectory())copyCode(path,destination,root,excluded);
  else if(/\.(?:mjs|js|ts|json|sql|yaml|yml|md|xml|csv|txt)$/.test(entry.name)&&!/(?:\.test|\.spec)\.[^.]+$/.test(entry.name))save(destination,readFileSync(path));
 }
}

// These files belong to the versioned Skill snapshots. Copy as read-only data
// without adding Python to the general code allowlist.
const skillResources=[
 {dir:'skill/doubao-medical-literature-monitoring',file:'scripts/render_overview_whiteboard.py',
  sha256:'acf8d2071ed147abda95a60f1b89bd4733c17e3cb587eb296b516444ff6e5444',code:'BACKEND_MONITOR_RESOURCE'},
 {dir:'skill/doubao-medical-literature-translation',file:'scripts/validate_translation_fidelity.py',
  sha256:'093251dee49dd28fa5d37e5f8c9262b0a50f40c3f0ac35db5ea30d0d5c56d4c5',code:'BACKEND_TRANSLATION_RESOURCE'}
];
function readSkillResources(root){
 const runtime=existsSync(join(root,'server/research-runtime/start.mjs'));
 const files=[];
 for(const {dir,file,sha256,code} of skillResources){
  if(!runtime&&!existsSync(join(root,dir)))continue; // Partial package fixtures.
  const asset=dir+'/'+file;
  let path=root;
  for(const part of asset.split('/')){
   path=join(path,part);
   const stat=lstatSync(path,{throwIfNoEntry:false});
   if(stat?.isSymbolicLink())throw Error('BACKEND_CODE_SYMLINK_REJECTED');
   if(!(path===join(root,asset)?stat?.isFile():stat?.isDirectory()))throw Error(code+'_REQUIRED');
  }
  const bytes=readFileSync(path);
  if(createHash('sha256').update(bytes).digest('hex')!==sha256)throw Error(code+'_MISMATCH');
  files.push({asset,bytes});
 }
 return files;
}

const researchFiles=['server/eeglab/inspect.py','server/research-analysis/feature-decode.py','services/research-methods/loopback.py',
 ...['serve.py','data_quality.py','descriptive_statistics.py','statistical_power.py','schema/v1.json'].map(name=>'services/research-methods/'+name)];
function copyResearchServices(source,target){
 if(!existsSync(join(source,'server/research-runtime/start.mjs')))return;
 for(const name of researchFiles){
  let path=source;
  for(const part of name.split('/')){
   path=join(path,part);
   if(lstatSync(path).isSymbolicLink())throw Error('BACKEND_CODE_SYMLINK_REJECTED');
  }
  save(join(target,name),readFileSync(path));
 }
}
const knowledgeFiles=['parser.py','embedding.py','run.py','verify_model.py','parser.Dockerfile','embedding.Dockerfile','dependencies.json','model.json','source-manifest.json'];
function copyKnowledgeServices(source,target){
 const root=join(source,'services/knowledge');if(!existsSync(root))return;
 if(lstatSync(root).isSymbolicLink()||lstatSync(join(source,'services')).isSymbolicLink())throw Error('BACKEND_CODE_SYMLINK_REJECTED');
 for(const name of knowledgeFiles){const path=join(root,name);if(!lstatSync(path).isFile()||lstatSync(path).isSymbolicLink())throw Error('BACKEND_KNOWLEDGE_SOURCE_REQUIRED');save(join(target,'services/knowledge',name),readFileSync(path));}
}

// Refresh only Hub code. The sealed, already-adapted private core is immutable.
export function refreshBackendHub({context,source=repository,sourceGit}){
 context=resolve(context);source=resolve(source);
 if(!/^[a-f0-9]{40}$/.test(sourceGit??'')||context===source||source.startsWith(context+'/'))throw Error('BACKEND_REFRESH_SCOPE_REJECTED');
 const previous=verifyBackendPackage(context);
 const hubPackage=JSON.parse(readFileSync(join(source,'package.json'))),sealedPackage=JSON.parse(readFileSync(join(context,'core/package.json')));
 if(hubPackage.dependencies?.nodemailer!==sealedPackage.dependencies?.nodemailer)throw Error('BACKEND_CORE_DEPENDENCY_REAPPROVAL_REQUIRED');
 const resources=['pages/h01/src/china.json','docs/reference/china-administrative-divisions/mca-2024.html','docs/reference/city-map-2026-11-10/manifest.json',...['Q74881-2548806680','Q956-2565775546','Q8686-2554225580'].map(id=>'docs/reference/city-map-2026-11-10/wikidata/'+id+'.json')];
 const bytes=resources.map(path=>({path,bytes:readFileSync(join(existsSync(join(source,path))?source:join(context,'hub'),path))}));
 const skillFiles=readSkillResources(source);
 rmSync(join(context,'hub'),{recursive:true});
 for(const dir of ['server','src','scripts','integrations','skill','deploy'])if(existsSync(join(source,dir)))copyCode(join(source,dir),join(context,'hub',dir),source);
 copyPlatformTools(source,join(context,'hub'));
 for(const {asset,bytes} of skillFiles)save(join(context,'hub',asset),bytes,0o400);
 copyKnowledgeServices(source,join(context,'hub'));
 copyResearchServices(source,join(context,'hub'));
 for(const file of bytes)save(join(context,'hub',file.path),file.bytes);
 save(join(context,'hub/package.json'),JSON.stringify({name:'researchhub-backend',private:true,type:'module',version:'1.0.0'})+'\n');
 save(join(context,'Dockerfile'),readFileSync(join(source,'deploy/backend.Dockerfile')));
 const hubFiles=codeInventory(join(context,'hub')),release={...previous,sourceGit,hubFiles,hubDigest:createHash('sha256').update(JSON.stringify(hubFiles)).digest('hex'),createdAt:new Date().toISOString(),productionMigrationPerformed:false};
 save(join(context,'release.json'),JSON.stringify(release,null,2)+'\n');verifyBackendPackage(context);return release;
}

function prepareRuntimeCore(core,expectedDigest,output){
 // Only the pinned, verified final core has already undergone every adaptation.
 // Never infer approval from the presence of a runtime marker in a source bundle.
 const policy=JSON.parse(readFileSync(new URL('./release-policy.json',import.meta.url),'utf8'));
 if(policy.schema==='researchhub-release-policy.v1'&&policy.coreDigest===expectedDigest){
  const target=join(output,'core');
  save(join(target,'core-manifest.json'),readFileSync(join(core,'core-manifest.json')));
  verifyCoreBundle(target,expectedDigest);
  const hub=JSON.parse(readFileSync(join(repository,'package.json')));
  const sealed=JSON.parse(readFileSync(join(target,'package.json')));
  if(!hub.dependencies?.nodemailer||hub.dependencies.nodemailer!==sealed.dependencies?.nodemailer)throw Error('BACKEND_CORE_DEPENDENCY_REAPPROVAL_REQUIRED');
  return {digest:expectedDigest,adaptations:[]};
 }
 const knowledgeAdaptation=applyKnowledgeAdminAdaptation({source:core,output:join(output,'core')});
 const schemaFile=join(output,'core/prisma/schema.prisma'),schema=readFileSync(schemaFile,'utf8');
 save(schemaFile,nativePrismaSchema(schema));
 save(join(output,'core/prisma/runtime-generator.json'),JSON.stringify({sourceSchemaSha256:createHash('sha256').update(schema).digest('hex'),binaryTargets:['native'],reason:'Generate the Prisma engine for the actual Linux build platform; database models and migrations are unchanged.'},null,2)+'\n');
 const packageFile=join(output,'core/package.json'),pkg=JSON.parse(readFileSync(packageFile));
 // Nodemailer is a Hub dependency, already pinned in its own package.json.
 pkg.dependencies.nodemailer=JSON.parse(readFileSync(join(repository,'package.json'))).dependencies.nodemailer;
 save(packageFile,JSON.stringify(pkg,null,2)+'\n');mkdirSync(join(output,'core/vendor'),{recursive:true});
 const npmrc=join(output,'build.npmrc');save(npmrc,'registry=https://registry.npmjs.org\nignore-scripts=true\naudit=false\nfund=false\nfetch-timeout=15000\nfetch-retries=1\n');
 execFileSync('npm',['install','--package-lock-only','--ignore-scripts','--no-audit','--no-fund','--userconfig='+npmrc],{cwd:join(output,'core'),stdio:['ignore','pipe','pipe'],timeout:180000});
 const result=sealCoreBundle(join(output,'core'));
 return {digest:result.digest,adaptations:[knowledgeAdaptation.kind]};
}

export function prepareBackendPackage({core,expectedDigest,output}){
 core=resolve(core);output=resolve(output);
 if(existsSync(output)||output===repository||output.startsWith(core+'/'))throw new Error('BACKEND_OUTPUT_REJECTED');
 const skillFiles=readSkillResources(repository);
 const verified=verifyCoreBundle(core,expectedDigest);mkdirSync(output,{recursive:true,mode:0o700});
 for(const item of verified.files)save(join(output,'core',item.path),readFileSync(join(core,item.path)));
 const result=prepareRuntimeCore(core,expectedDigest,output);
 for(const dir of ['server','src','scripts','integrations','skill','deploy'])if(existsSync(join(repository,dir)))copyCode(join(repository,dir),join(output,'hub',dir));
 copyPlatformTools(repository,join(output,'hub'));
 for(const {asset,bytes} of skillFiles)save(join(output,'hub',asset),bytes,0o400);
 const resources=['pages/h01/src/china.json','docs/reference/china-administrative-divisions/mca-2024.html','docs/reference/city-map-2026-11-10/manifest.json',...['Q74881-2548806680','Q956-2565775546','Q8686-2554225580'].map(id=>'docs/reference/city-map-2026-11-10/wikidata/'+id+'.json')];
 copyKnowledgeServices(repository,join(output,'hub'));
 copyResearchServices(repository,join(output,'hub'));
 for(const path of resources)save(join(output,'hub',path),readFileSync(join(repository,path)));
 save(join(output,'hub/package.json'),JSON.stringify({name:'researchhub-backend',private:true,type:'module',version:'1.0.0'})+'\n');
 save(join(output,'Dockerfile'),readFileSync(new URL('./backend.Dockerfile',import.meta.url)));
 save(join(output,'.dockerignore'),'build.npmrc\n*.env\n.env*\n**/node_modules\n');
 const hubFiles=codeInventory(join(output,'hub'));
 const release={schemaVersion:1,kind:'researchhub-private-backend',sourceCoreDigest:expectedDigest,coreDigest:result.digest,adaptations:result.adaptations,hubFiles,hubDigest:createHash('sha256').update(JSON.stringify(hubFiles)).digest('hex'),createdAt:new Date().toISOString(),productionMigrationPerformed:false};
 save(join(output,'release.json'),JSON.stringify(release,null,2)+'\n');return release;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{const[core,expectedDigest,output]=process.argv.slice(2);if(!core||!expectedDigest||!output)throw new Error('BACKEND_ARGUMENTS_REJECTED');const r=prepareBackendPackage({core,expectedDigest,output});console.log(JSON.stringify({kind:r.kind,coreDigest:r.coreDigest,hubDigest:r.hubDigest,files:r.hubFiles.length}));}
 catch(error){console.error(error.message?.startsWith('BACKEND_')||error.message?.startsWith('CORE_')?error.message:'BACKEND_PACKAGE_FAILED');process.exitCode=1;}
}
