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
 assert.equal(progress('execution_needs_check').active,'prepare');
 assert.equal(progress('unknown').active,null);
});
test('visit priority requires actual execution and permission, independent of task totals',()=>{
 assert.equal(progress('protocol_executing').active,'visits');
 assert.equal(progress('protocol_executing',[],false).active,null);
 assert.match(progress('protocol_executing',[],true,0).detail,/受试者/);
});
