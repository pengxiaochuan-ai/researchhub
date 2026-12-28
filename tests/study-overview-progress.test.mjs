import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewProgress} from '../src/study-overview-progress.js';

const progress=(status,protocols=[],canReadVisits=true,subjects=1)=>overviewProgress({
 preparation:{status,protocols},workflowCapabilities:{canReadVisits},counts:{subjects}
});
test('recommend preparation without implying approval, activation or a completed study',()=>{
 assert.match(progress('protocol_required').detail,/提交审核/);
 assert.match(progress('protocol_required',[{status:'pending_review'}]).detail,/查看审核进度/);
 assert.match(progress('protocol_approved').detail,/启用/);
 assert.match(progress('execution_needs_check').detail,/窗口/);
 for(const status of ['protocol_required','protocol_approved','execution_needs_check']){
  assert.equal(progress(status).preparing,true);
 }
 assert.equal(progress('unknown').preparing,false);
});
test('execution keeps enrollment and permission hints without claiming the current page is a visit',()=>{
 assert.deepEqual(progress('protocol_executing'),{preparing:false,detail:null});
 assert.match(progress('protocol_executing',[],false).detail,/访视权限/);
 assert.match(progress('protocol_executing',[],true,0).detail,/受试者/);
});
