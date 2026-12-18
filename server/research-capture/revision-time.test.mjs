import test from 'node:test';
import assert from 'node:assert/strict';
import {originalRevisionTime,revisionTransaction} from './revision-time.mjs';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
const {load}=runtimeDependencies();
const hash=load('study-operations/formal-response-policy','formalResponseHash');
const verify=load('study-operations/formal-response-history','verifyFormalRevisionEnvelope');
function revision(createdAt='2026-12-18T06:00:00.000Z'){
 const envelope={hashVersion:'formal-response-v1',tenantId:'t',studyGroupId:'g',researchProjectId:'p',responseId:'r',assignmentId:'a',formVersionId:'f',subjectId:'s',enrollmentId:'e',subjectVisitId:'v',protocolVersionId:'pv',policyVersionId:'policy',policyHash:'h',revisionNo:1,previousRevisionId:null,answers:{n:3},score:null,scoreAlgorithm:null,source:'researcher',actorKind:'account',actorId:'tester',reason:null,changes:{before:{},after:{n:3}},sourceSubmittedAt:null,createdAt};
 return {...envelope,createdAt:new Date(createdAt),contentHash:hash(envelope)};
}
test('legacy local timestamp is decoded only under the unmodified native hash',async()=>{
 const row=revision(),local={...row,createdAt:new Date(+row.createdAt+28800000)};
 assert.equal(originalRevisionTime(row,verify),row);
 assert.throws(()=>verify(local));
 const tx=revisionTransaction({$queryRaw:async()=>[local]},verify);
 const [fixed]=await tx.$queryRaw`SELECT * FROM public.form_response_revision WHERE id=${'r'}`;
 assert.deepEqual(fixed,row);assert.deepEqual(verify(fixed),verify(row));
 assert.equal((await tx.$queryRaw`SELECT * FROM unrelated`)[0],local);
 for(const tampered of [{...local,answers:{n:4}},{...local,createdAt:new Date(+local.createdAt+1)},{...local,subjectId:'other'}])
  assert.throws(()=>originalRevisionTime(tampered,verify),e=>e.getResponse().code==='FORM_REVISION_INTEGRITY_INVALID');
 const current=revision('2026-12-20T12:00:00.000Z');
 assert.throws(()=>verify(originalRevisionTime({...current,createdAt:new Date(+current.createdAt+28800000)},verify)));
});
