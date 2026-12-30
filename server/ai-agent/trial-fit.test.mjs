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

test('separate stroke and drug dependence; distinguish course, adjunct and mechanism studies without changing v1',async()=>{
 const subset=[
  paper('stroke',{title:'Acupuncture for post-ischemic stroke insomnia'}),
  paper('dependence',{title:'Acupuncture combined with gradual reduction for benzodiazepine-dependent insomnia'}),
  paper('adjunct',{title:'Acupuncture combined with medication for insomnia'}),
  paper('courses',{title:'Different acupuncture courses for insomnia',text:'Patients with insomnia were randomly assigned to receive four or eight weeks of acupuncture.'}),
  paper('imaging',{title:'Acupuncture and functional connectivity in chronic insomnia'}),
  paper('medication',{text:'Patients with insomnia were randomly divided into an acupuncture group and a medication group. Estazolam was given in the medication group.'})
 ];
 assert.equal(assessTrialFit(subset[0],'针刺干预失眠','随机对照研究',true).tier,'matched');
 const r=await runResearchReview({taskPlan,query,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,
  tokenBudget:12288,recordUsage:()=>{},search:async()=>({sources:subset,receipts:[{index:'europepmc',design:'rct',status:'complete',returned:6,total:6}]}),
  synthesize:async()=>({text:'{"items":[]}',runtimeEvidence:{providerCalls:1}})});
 const v=assertReviewOutput(r.validation,{sources:r.sources,runtime:r.runtimeEvidence});
 assert.equal(v.screenVersion,4);
 assert.deepEqual(v.rows.map(r=>r.fit.tier),['matched','matched','matched','matched','subgroup','subgroup']);
 for(const cue of ['特定人群（卒中后）','药物依赖','比较针刺疗程','联合干预','脑影像或机制研究','设药物组','艾司唑仑'])assert.ok(r.text.includes(cue),cue);
 const medication=v.rows.find(r=>r.fit.reason.includes('药物组'));
 assert.equal(medication.fields.filter(f=>f.field==='分组与对照').length,2);
 assert.ok(v.rows.every(r=>!r.summary));
});

test('allow explicit named arms, never an inference from a results sentence or an unmentioned sham',async()=>{
 const {supportedComparison}=await import('./research-review.mjs');
 const text='Patients were randomized into an acupuncture group and a medication group.';
 assert.ok(supportedComparison({text},text,'针刺组与药物组对照'));
 for(const claim of ['针刺组与假针对照','针刺可显著改善睡眠'])assert.equal(supportedComparison({text},text,claim),false);
 const result='Results Patients assigned to acupuncture and medication improved.';
 assert.equal(supportedComparison({text:result},result,'针刺组与药物组对照'),false);
});

test('retain historical tiers and separate age, resistant and menopausal cohorts in new answers',async()=>{
 const {screenTrial}=await import('./trial-fit.mjs');
 for(const term of ['insomnia in the elderly','intractable insomnia','climacteric insomnia']){
   const entry=paper('trial',{title:'Acupuncture for '+term});
   assert.equal(screenTrial(entry,'针刺干预失眠','随机对照研究',true,2).tier,'matched');
   assert.equal(screenTrial(entry,'针刺干预失眠','随机对照研究',true).tier,'subgroup');
 }
});

test('derived exploratory analysis stays outside direct evidence; preserve explicit medication arm across sentences',async()=>{
 const reused=paper('derived',{title:'Acupuncture for insomnia in advanced cancer: exploratory RCT',text:'Data were drawn from a pragmatic randomized clinical trial for pain. Participants were assigned to acupuncture or massage.'});
 const arms='Patients with insomnia were randomly divided into a warm acupuncture group and a western medication group.';
 const quote='Participants were assigned to warm acupuncture or medication.';
 const original=paper('prospective',{title:'Acupuncture for insomnia: exploratory RCT',text:arms+' '+quote});
 const run=async first=>{
  const result=await runResearchReview({taskPlan,query,networkEnabled:true,authorize:async()=>true,authorizeNetwork:async()=>true,
   tokenBudget:12288,recordUsage:()=>{},search:async()=>({sources:[reused,first],receipts:[{index:'europepmc',design:'rct',status:'complete',returned:2,total:2}]}),
   synthesize:async({text})=>{
    assert.deepEqual(JSON.parse(text).sources.map(s=>s.id),['W1']);
    return {text:JSON.stringify({items:[{id:'W1',quote,summary:'比较蒙医温针与常规治疗对睡眠的影响。'}]}),runtimeEvidence:{providerCalls:1}};
   }});
  return assertReviewOutput(result.validation,{sources:result.sources,runtime:result.runtimeEvidence}).rows;
 };
 const rows=await run(original);
 assert.equal(rows[1].indirect,true);
 assert.match(rows[1].fit.reason,/既有试验/);
 assert.equal(rows[0].summary,'比较蒙医温针与药物治疗对睡眠的影响。');
 const standard=await run({...original,text:'All patients also received standard care. '+original.text});
 assert.equal(standard[0].summary,'比较蒙医温针与常规治疗对睡眠的影响。');
});
