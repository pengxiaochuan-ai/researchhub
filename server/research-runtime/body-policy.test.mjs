import test from'node:test';import assert from'node:assert/strict';import{runtimeBodyKind}from'./body-policy.mjs';
test('multipart parsing is confined to existing bounded upload routes',()=>{
 assert.equal(runtimeBodyKind('POST','/api/knowledge/docs/import','multipart/form-data; boundary=synthetic'),'multipart');
 for(const [method,path,type]of [['PUT','/api/knowledge/docs/import','multipart/form-data; boundary=x'],['POST','/api/auth/login','multipart/form-data; boundary=x'],['POST','/api/knowledge/docs/import','multipart/form-data'],['POST','/api/knowledge/docs/import','application/octet-stream']])assert.equal(runtimeBodyKind(method,path,type),'rejected');
 assert.equal(runtimeBodyKind('PATCH','/api/knowledge/docs/id','application/json; charset=utf-8'),'json');
});
test('shared session material upload accepts multipart only on its exact POST route',()=>{
 assert.equal(runtimeBodyKind('POST','/api/sessions/session-1/materials','multipart/form-data; boundary=synthetic'),'multipart');
 for(const [method,path]of [['PUT','/api/sessions/s/materials'],['POST','/api/sessions/s/materials/receipts/key'],['POST','/api/sessions/s/commands'],['POST','/api/sessions/../materials']])assert.equal(runtimeBodyKind(method,path,'multipart/form-data; boundary=x'),'rejected');
});
test('research data uses bounded multipart, binary chunks require an exact session upload route',()=>{
 const mime='multipart/form-data; boundary=synthetic',chunk='application/octet-stream',base='/api/sessions/s1/';
 const path=base+'media-uploads/12345678-1122-3344-aabb-0123456789ab/chunks/1';
 assert.equal(runtimeBodyKind('POST',base+'research-data',mime),'multipart');
 assert.equal(runtimeBodyKind('POST',path,chunk),'chunk');
 for(const [method,key,type] of [
  ['PUT',path,chunk],['POST',path,mime],['POST',path+'/ignored',chunk],
  ['POST',path.replace('chunks/1','chunks/-1'),chunk],['POST',path.replace('12345678','BAD'),chunk],
  ['POST',base+'research-data',chunk],['POST',base+'research-data-imports',mime],
 ])assert.equal(runtimeBodyKind(method,key,type),'rejected');
});
