import test from 'node:test';
import assert from 'node:assert/strict';
import {currentReturnReason} from './current-return-reason.mjs';

test('return reason reads only current authorized response, with full scope, revision and content binding',async()=>{
 const scope={tenantId:'tenant',studyGroupId:'group',researchProjectId:'project'};
 const response={id:'response',review:'review_returned',version:4,ref:{responseId:'response',revisionNo:2,assignmentId:'assignment',contentHash:'b'.repeat(64)}};
 let events=[{action:'review_returned',reason:'请复核观察值。'}],reads=0;
 const tx={$queryRaw:async (parts,...args)=>{
  assert.deepEqual(args,['tenant','group','project','response','assignment',4,2,response.ref.contentHash]);
  assert.match(parts.join('?'),/currentRevisionId/);reads++;return events;
 }};
 const returned=await currentReturnReason(tx,scope,'assignment',response);
 assert.equal(returned.returnReason,events[0].reason);
 assert.equal(response.returnReason,undefined);
 await currentReturnReason(tx,scope,'different',response);
 await currentReturnReason(tx,scope,'assignment',{...response,review:'review_approved'});
 assert.equal(reads,1);
 for(events of [[],[{action:'review_approved',reason:'do not expose'}]]){
  assert.equal((await currentReturnReason(tx,scope,'assignment',response)).returnReason,undefined);
 }
});
