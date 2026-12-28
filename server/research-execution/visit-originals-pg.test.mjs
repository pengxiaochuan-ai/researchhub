import test from 'node:test';
import assert from 'node:assert/strict';
import {withFeatureFlowFixture} from '../research-analysis/feature-flow-fixture.mjs';
import {createOriginalVisitCheck} from './visit-originals-fixture.mjs';

test('paired visits use independent review, committed originals and verified storage for completion and reverify',async()=>{
 const beforeComplete=createOriginalVisitCheck({interrupt:true});
 await withFeatureFlowFixture(async f=>{
  const expected=f.subjects.flatMap(s=>[s.visitId,s.later]).filter(Boolean);
  assert.equal(expected.length,5); // one subject has no follow-up
  assert.equal(await f.tx.subjectVisit.count({where:{id:{in:expected},status:'completed'}}),expected.length);
 },{fixedPair:true,beforeComplete});
});
