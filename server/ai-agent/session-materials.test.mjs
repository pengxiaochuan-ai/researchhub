import test from 'node:test';import assert from 'node:assert/strict';
const api=await import('./session-materials.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return null;throw e;});
test('material upload identity is content-bound and does not persist original filenames',()=>{
  assert.ok(api,'session materials implementation is missing');
  const inspected={sha256:'a'.repeat(64),extension:'txt',contentType:'text/plain',storageFilename:'knowledge_aaaaaaaaaaaaaaaa.txt'};
  const first=api.materialUploadIdentity(inspected,15),same=api.materialUploadIdentity({...inspected,originalname:'sensitive-name.txt'},15);
  assert.equal(first,same);assert.notEqual(first,api.materialUploadIdentity(inspected,16));
  assert.throws(()=>api.materialUploadIdentity({...inspected,extension:'csv'},15),/HUB_MATERIAL_FORMAT_UNAVAILABLE/);
  assert.throws(()=>api.materialUploadIdentity(inspected,0),/HUB_MATERIAL_FILE_INVALID/);
});
test('material status projection hides storage paths and fails closed on missing parents',()=>{
  assert.ok(api,'session materials implementation is missing');
  const row={id:'material',state:'importing',version:2,deleted_at:null,kb_id:'base',source_file_id:'source',import_task_id:'task',doc_id:null,created_at:new Date(0)};
  const native={source:{id:'source',kbId:'base',filename:'knowledge_safe.txt'},task:{id:'task',sourceFileId:'source',status:'processing',stage:'parsing',progress:50},doc:null};
  assert.deepEqual(api.projectSessionMaterial(row,native),{id:'material',version:2,state:'importing',stage:'parsing',name:'knowledge_safe.txt',progress:50,kbId:'base',docId:null,available:false,createdAt:new Date(0).toISOString()});
  const paged=api.projectSessionMaterial(row,{...native,task:{...native.task,stage:'parsing:192:452'}});
  assert.equal(paged.stage,'parsing');assert.equal(paged.parsedPages,192);assert.equal(paged.totalPages,452);
  const malformed=api.projectSessionMaterial(row,{...native,task:{...native.task,stage:'parsing:500:452'}});
  assert.equal(malformed.parsedPages,undefined);
  const missing=api.projectSessionMaterial(row,{source:null,task:null,doc:null});assert.equal(missing.available,false);assert.equal(missing.state,'failed');
  const removed=api.projectSessionMaterial({...row,deleted_at:new Date(0)},native);assert.equal(removed.state,'removed');assert.equal(removed.available,false);
  assert(!JSON.stringify(missing).includes('storageKey'));
});
test('unavailable material never exposes the current title or links of a changed private parent',()=>{
  const row={id:'material',state:'failed',version:3,deleted_at:null,kb_id:'changed-base',source_file_id:'source',import_task_id:'task',doc_id:'changed-doc',created_at:new Date(0)};
  const result=api.projectSessionMaterial(row,{source:{filename:'source.txt'},task:{stage:'complete',progress:100},doc:{title:'Another owners private title'}});
  assert.equal(result.name,'资料不可用');assert.equal(result.kbId,null);assert.equal(result.docId,null);
});
test('blocked tasks distinguish an actionable native identity decision from permanent isolation',()=>{
 const row={id:'material',state:'blocked',version:3,deleted_at:null,kb_id:'base',source_file_id:'source',import_task_id:'task',doc_id:null,created_at:new Date(0)};
 const parents={source:{filename:'knowledge_safe.txt'},task:{id:'task',status:'blocked',stage:'awaiting_confirmation',errorCode:'DIRECT_IDENTIFIER_CONFIRMATION_REQUIRED'},doc:null};
 const pending=api.projectSessionMaterial(row,parents);
 assert.equal(pending.decisionRequired,true);assert.equal(pending.importTaskId,'task');assert.equal(pending.available,false);
 const discarded=api.projectSessionMaterial(row,{...parents,task:{...parents.task,stage:'discarded',errorCode:'DIRECT_IDENTIFIER_DISCARDED'}});
 assert.equal(discarded.decisionRequired,false);assert.equal(discarded.importTaskId,null);
});

test('library selection is bound to the upload receipt and exposes only verified personal scope',()=>{
 const file={extension:'txt',sha256:'b'.repeat(64),contentType:'text/plain'};
 assert.notEqual(api.materialUploadIdentity(file,2,'one'),api.materialUploadIdentity(file,2,'two'));
 assert.throws(()=>api.materialUploadIdentity(file,2,'../other'));
 const row={id:'m',version:3,state:'ready',kb_id:'b',doc_id:'d',tenant_id:'t',study_group_id:'g',research_project_id:'p',account_id:'a',deleted_at:null,created_at:new Date()};
 const base={id:'b',name:'本课题文献',visibility:'private',ownerAccountId:'a',tenantId:'t',studyGroupId:'g',researchProjectId:'p'};
 const view=changes=>api.projectSessionMaterial(row,{base:{...base,...changes},doc:{id:'d',title:'题名',reviewed:false}});
 assert.equal(view().libraryName,base.name);assert.equal(view().reviewed,false);
 for(const patch of [{visibility:'tenant'},{ownerAccountId:'other'},{researchProjectId:'other'},{studyGroupId:'other'},{tenantId:'other'}])assert.equal(view(patch).libraryName,undefined);
});
