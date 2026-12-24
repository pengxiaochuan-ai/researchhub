import test from 'node:test';
import assert from 'node:assert/strict';
import {adjacentEvidence} from './adjacent-methods.mjs';

const population='The study included patients with major depressive disorder and patients with other psychiatric disorders.';
const method='Participants underwent functional near-infrared spectroscopy during a cognitive task.';
const design='We developed a classifier at the first site, which was validated using data from the remaining sites.';
const result='Cortical responses distinguished between the primary diagnosis and other disorders.';
const record=(...sentences)=>({title:'Independent study',coverage:'abstract',text:sentences.join(' '),types:[]});
const basis={focus:'external',methods:['近红外脑成像','语音'],populations:['抑郁相关人群'],ids:['W1']};
const full=record(population,method,design,result);
const assess=(source,overrides)=>adjacentEvidence(source,{...basis,...overrides});

test('an observed cross-site method precedent is separate from same-disease syndrome validation',()=>{
 const evidence=assess(full);
 assert.deepEqual(evidence.methods,['近红外脑成像']);
 assert.deepEqual(evidence.fields.map(x=>x.field),['研究人群','测量方法','相近设计线索','结果线索']);
 assert.deepEqual(evidence.fields.map(x=>x.quote),[population,method,design,result]);
 for(const f of evidence.fields){
  assert.equal(full.text.slice(f.offset,f.offset+f.quote.length),f.quote);
  assert.ok(Array.isArray(f.mentions));
 }
 assert.match(evidence.summary,/跨疾病/);
 assert.deepEqual(evidence.fields.at(-1).mentions,['分类鉴别']);
 assert.match(evidence.summary,/同病异证/);
 assert.match(evidence.summary,/方法参考/);
 assert.doesNotMatch(evidence.summary,/语音/);
 assert.deepEqual(evidence,assess(structuredClone(full)));
});

test('method and outcome may share a quotation but the antecedent measurement must be performed',()=>{
 const quote='The patterns detected by near-infrared spectroscopy distinguished between depression and other disorders.';
 const evidence=assess(record(population,design,quote));
 assert.equal(evidence.fields.find(f=>f.field==='测量方法').quote,quote);
 assert.equal(evidence.fields.find(f=>f.field==='结果线索').quote,quote);
});

test('change, reliability and added value need performed designs, not just search words',()=>{
 for(const [focus,done] of [
  ['change','Compared with baseline, patients showed improved scores after treatment.'],
  ['repeat','Test-retest reliability was high.'],
  ['incremental','The combined model outperformed the individual classifiers.']
 ]){
  const study=record(population,method,done);
  assert.ok(assess(study,{focus}),focus);
  assert.equal(assess(study),null);
  assert.equal(assess(record(population,method,'Previous studies showed promising results.', 'We plan to examine the '+focus+'.'),{focus}),null);
 }
});

test('population, observed method, completed design and observed outcome are all necessary',()=>{
 for(const missing of [population,method,design,result]){
  assert.equal(assess(record(...[population,method,design,result].filter(s=>s!==missing))),null,missing);
 }
 for(const changed of [{focus:'other'},{methods:['语音']},{populations:[]},{populations:['胆石症相关人群']}]){
  assert.equal(assess(full,changed),null);
 }
 for(const altered of [{coverage:'title'},{types:['Review']},{title:'Study protocol for brain imaging'},{title:'Retracted publication'},{title:'An experiment in mice'}]){
  assert.equal(assess({...full,...altered}),null);
 }
 assert.equal(assess({...record(population,design,result),title:'A study using fNIRS'}),null);
});

test('internal folds, prior work, unrealized objectives, negated evidence and animal work cannot fill a gap',()=>{
 for(const line of [
  'Multi-center external validation is required before screening.',
  'External validation was not performed.',
  'The algorithm was validated using internal cross-validation.',
  'Researchers used an externally validated symptom scale.',
  'Earlier research showed the classifier was externally validated.',
  'The algorithm will be validated using data from the remaining sites.',
  'The authors recommended external validation in another site.',
  'An external validation was conducted in mice.'
 ])assert.equal(assess(record(population,method,line,result)),null,line);
 for(const line of ['We did not collect fNIRS data.','Previous studies used fNIRS.','A future study could use fNIRS.','fNIRS remains an appealing option.'])
  assert.equal(assess(record(population,line,design,result)),null,line);
 for(const line of ['The groups showed no differences.','Previous work showed differences between groups.','Patients were expected to show improvement.'])
  assert.equal(assess(record(population,method,design,line)),null,line);
});

test('measuring depression as a secondary outcome does not establish a depression cohort',()=>{
 const scale='Tinnitus patients completed the Hamilton Depression Scale before and after the intervention.';
 const measured=record(scale,method,'Activity in the auditory cortex increased after treatment.');
 assert.equal(assess(measured,{focus:'change'}),null);
 const irrelevant=record('The cardiology cohort was screened for depression.',method,design,result);
 assert.equal(assess(irrelevant),null);
});

test('only methods with a verified quote count, including overlapping method labels',()=>{
 const mixed=record('Patients with depression participated in this study.','We recorded fNIRS and EEG during rest.',
  'The model was externally validated in a separate cohort.','Classification accuracy was higher in the test group.');
 const evidence=assess(mixed,{methods:['脑电','近红外脑成像','语音']});
 assert.deepEqual(new Set(evidence.methods),new Set(['脑电','近红外脑成像']));
 assert.doesNotMatch(evidence.summary,/跨疾病/);
});

test('clinical and imaging endpoints remain distinct in the adjacent method summary',()=>{
 const follow='The treatment group showed lower symptom scores at follow-up compared with baseline after treatment.';
 const imaging='fNIRS analyses revealed changes in activation and functional connectivity.';
 const evidence=assess(record(population,method,follow,imaging),{focus:'change'});
 assert.deepEqual(evidence.fields.at(-1).mentions,['脑区激活','功能连接']);
 assert.equal(evidence.fields.at(-1).quote,imaging);
 assert.match(evidence.summary,/脑区激活、功能连接/);
 assert.match(evidence.summary,/独立辨证复评/);
 assert.doesNotMatch(evidence.summary,/抑郁症状评分|改善/);
});
