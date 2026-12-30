import test from 'node:test';
import assert from 'node:assert/strict';
import {selectPapers,runResearchReview,assertReviewOutput} from './research-review.mjs';
import {routeSkillTask} from './skill-routing.mjs';
import {assessTrialFit} from './trial-fit.mjs';

const query='针刺治疗失眠的随机对照试验证据如何？';
const {taskPlan}=routeSkillTask({text:query,context:{kind:'hub'},researchReviewEnabled:true,smartSearchEnabled:true,researchDesignEnabled:true,networkIntent:{schema:'hub-network-intent.v1',enabled:true},asOf:'2026-12-29'});
const paper=(id,opts={})=>({id,index:'europepmc',design:'rct',coverage:'abstract',title:'Acupuncture for insomnia',text:'Participants were assigned to acupuncture or sham acupuncture.',types:['Randomized Controlled Trial'],url:'https://example.org/'+id,...opts});
const pool=[paper('secondary',{title:'Acupuncture for insomnia: secondary analysis'}),paper('specific',{title:'Acupuncture for post-stroke insomnia'}),paper('sham',{text:'Patients were randomly allocated to CBT or sham acupuncture.'}),paper('main',{index:'pubmed'}),paper('review',{types:['Review']} )];
test('sort the entire pool before truncation, keep subgroup separate, never infer active treatment from sham',()=>{
 const {sources}=selectPapers(pool,{...taskPlan.plan,limit:2});
 assert.deepEqual(sources.map(s=>s.recordId),['main','specific']);
 const dup=[{...pool[0],doi:'10.0/foo'},{...pool[3],doi:'10.0/FOO'}];
 assert.equal(selectPapers(dup,taskPlan.plan).sources[0].recordId,'main');
});
test('distinguish treatment and patients from a passing mention',()=>{
 for(const [title,text] of [
  ['Study of electroacupuncture for depression','Participants were assigned to CBT or sham electroacupuncture.'],
  ['Study of depression','Previous studies used electroacupuncture. Participants were assigned to counselling or usual care.'],
  ['Electroacupuncture in asthma','Patients with asthma were recruited. Depression was a secondary endpoint.']
 ])assert.equal(assessTrialFit(paper('a',{title,text}),'电针干预抑郁症','随机对照研究',true).tier,'indirect');
});
test('verify each classification on replay, never ask the model to combine indirect evidence',async()=>{
 const r=await runResearchReview({taskPlan,query,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,
  tokenBudget:12288,recordUsage:()=>{},search:async()=>({sources:pool,receipts:[{index:'europepmc',design:'rct',status:'complete',returned:4,total:4},{index:'pubmed',design:'rct',status:'complete',returned:1,total:1}]}),
  synthesize:async({text})=>{
    assert.deepEqual(JSON.parse(text).sources.map(s=>s.id),['W1','W2']);
    return {text:'{"items":[]}',runtimeEvidence:{providerCalls:1}};
  }});
 const evidence={sources:r.sources,runtime:r.runtimeEvidence};
 const review=assertReviewOutput(r.validation,evidence);
 assert.deepEqual(review.rows.map(r=>r.fit.tier),['matched','subgroup','indirect','indirect','indirect']);
 assert.match(r.text,/假针〔W1、W2〕/);
 assert.match(r.text,/特定人群/);
 for(const row of review.rows)assert.ok(r.text.includes(row.id));
 const tampered=structuredClone(r.validation);tampered.review.rows[2].fit.tier='matched';
 assert.throws(()=>assertReviewOutput(tampered,evidence),{code:'HUB_WEB_CONTEXT_CHANGED'});
});
