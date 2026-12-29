import test from 'node:test';
import assert from 'node:assert/strict';
import {subjectUrl,readSubjectRoute} from '../src/research-subjects-session.js';
test('return visit is optional and only valid as a single identifier on an individual subject',()=>{
 const read=href=>readSubjectRoute('s04',href.split('?')[1]);
 const url=subjectUrl('s04','study','subject','visit');
 assert.deepEqual(read(url),{studyId:'study',subjectId:'subject',returnVisitId:'visit'});
 assert.deepEqual(read(subjectUrl('s04','study','subject')),{studyId:'study',subjectId:'subject'});
 for(const bad of ['', 'a&returnVisitId=b', 'a%2Fb','https://example.org/']){
  assert.throws(()=>read(url.replace(/visit$/,bad)));
 }
 assert.throws(()=>subjectUrl('s03','study',undefined,'visit'));
 assert.throws(()=>readSubjectRoute('s03','formalSubjects=1&studyId=study&returnVisitId=visit'));
});
