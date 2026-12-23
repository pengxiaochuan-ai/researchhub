import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {displayAnswer, fieldErrors, schemaFields} from '../../src/formal-capture-session.js';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createResearchFormPolicy} from './form-policy.mjs';
import {visitCrfs} from './visit-crfs.mjs';

const {load} = runtimeDependencies();
const policy = createResearchFormPolicy(Object.fromEntries(
  ['normalizeFormSchema', 'normalizeAndValidateAnswers', 'scorePublishedFormResponse']
    .map(name => [name, load('study-operations/study-forms-policy', name)])
));
const getForm = key => visitCrfs.find(form => form.key === key);

test('four fixed, unscored staff CRFs round-trip through formal schema and capture', () => {
  assert.deepEqual(visitCrfs.map(form => form.key), [
    'tcm-baseline-v1', 'tcm-recheck-v1', 'ear-vitals-v1', 'sample-collection-v1'
  ]);
  const keys = new Set();
  for (const {schema, source, name, allowedCaptureModes, scoring, category} of visitCrfs) {
    assert.equal(source.sha256, '0854b70e17af3dcf700cf8e7facc4a07d3cd7dfb610e4b8711dbc3154588b39c');
    assert.equal(source.title, 'CRF表 V1.0（2026-11-27）');
    assert.ok(source.section && schema.presentation.attribution.includes(source.section));
    assert.equal(schema.presentation.title, name);
    assert.equal(category, '研究表单');
    assert.deepEqual(allowedCaptureModes, ['researcher']);
    assert.deepEqual(policy.normalizeFormSchema(schema), schema);
    assert.deepEqual(schemaFields(schema), schema.fields);
    assert.equal(scoring, null);
    for (const field of schema.fields) {
      assert.ok(!keys.has(field.key), field.key);
      keys.add(field.key);
      assert.equal(field.score, false);
      assert.equal(typeof field.required, 'boolean');
      assert.doesNotMatch(field.label, /姓名|电话|住址|拼音|签字|身份证|签名/);
      assert.ok(!Object.hasOwn(field, 'default') && !Object.hasOwn(field, 'defaultValue'));
    }
    assert.deepEqual(policy.normalizeAndValidateAnswers(schema, {}), {});
    const empty = policy.scorePublishedFormResponse(schema, scoring, {});
    assert.equal(empty.total, null);
    assert.equal(empty.algorithm, null);
    assert.equal(empty.complete, false);
    assert.equal(empty.missingRequired, fieldErrors(schema.fields, {}).length);
  }
});

test('baseline and week 8 preserve 21 symptom rows, absence, unassessed and unanswered', () => {
  for (const key of ['tcm-baseline-v1', 'tcm-recheck-v1']) {
    const {schema} = getForm(key);
    const symptoms = schema.fields.filter(field => field.key.includes('_sx'));
    assert.equal(symptoms.length, 21);
    // Digest of the 21 original labels in CRF order, one per line (pp. 13, 15).
    const labels = symptoms.map(field => field.label).join('\n');
    assert.equal(createHash('sha256').update(labels).digest('hex'), 'f13f39d1734c2697c8c017f4f4049327ed0a278eac57e7c4eb43154e2d254f4b');
    for (const field of symptoms) {
      assert.equal(field.required, true);
      assert.deepEqual(field.options.map(option => option.value), ['present', 'absent', 'not_assessed']);
    }
    const [a, b, c] = symptoms;
    const answers = {[a.key]: 'absent', [b.key]: 'not_assessed'};
    assert.deepEqual(policy.normalizeAndValidateAnswers(schema, answers), answers);
    assert.match(displayAnswer(answers[a.key], a), /无/);
    assert.match(displayAnswer(answers[b.key], b), /未评/);
    assert.equal(displayAnswer(answers[c.key], c), '未填写');
    assert.throws(() => policy.normalizeAndValidateAnswers(schema, {[c.key]: '0'}), /INVALID_OPTION/);
    const change = schema.fields.find(field => field.label === '主证变化');
    if (key === 'tcm-baseline-v1') assert.equal(change, undefined);
    else assert.deepEqual(change.options.map(option => option.label), ['相同', '改变', '无法比较']);
  }
});

test('first assessment and post-stimulation readings remain independent and never sum', () => {
  const {schema, scoring} = getForm('ear-vitals-v1');
  assert.deepEqual(schema.fields.filter(field => field.unit).map(field => field.unit), ['mmHg', 'mmHg', '次/分', 'mmHg', 'mmHg', '次/分']);
  const answers = {pre_status: 'done', pre_sbp: 120, pre_dbp: 80, pre_pulse: 75,
    post_status: 'partial', post_sbp: 118, post_reason: '合成记录，部分未测'};
  assert.deepEqual(policy.normalizeAndValidateAnswers(schema, answers), answers);
  const result = policy.scorePublishedFormResponse(schema, scoring, answers);
  assert.equal(result.total, null);
  assert.equal(result.scoredCount, 0);
  assert.throws(() => policy.normalizeAndValidateAnswers(schema, {pre_pulse: -1}), /OUT_OF_RANGE/);
  assert.throws(() => policy.normalizeAndValidateAnswers(schema, {post_pulse: 1.5}), /INVALID_TYPE/);
});

test('sample results allow actual fractional amounts or missing with a reason, never plan values', () => {
  const {schema} = getForm('sample-collection-v1');
  assert.deepEqual(schema.fields.filter(field => field.unit).map(field => field.unit), ['mL', 'g']);
  const answers = {blood_status: 'collected', blood_ml: 7.5, stool_status: 'not_collected', sample_reason: '合成记录，未留取'};
  assert.deepEqual(policy.normalizeAndValidateAnswers(schema, answers), answers);
  assert.equal(schema.fields.find(field => field.key === 'blood_ml').required, false);
  assert.equal(schema.fields.find(field => field.key === 'stool_g').required, false);
  assert.throws(() => policy.normalizeAndValidateAnswers(schema, {stool_g: -0.1}), /OUT_OF_RANGE/);
  assert.throws(() => policy.normalizeAndValidateAnswers(schema, {blood_ml: '10'}), /INVALID_TYPE/);
});

test('conditional record requirements are consistent on screen and in the writer',()=>{
 const complete=(key,answers,expected)=>{
  const {schema,scoring}=getForm(key);
  assert.equal(fieldErrors(schema.fields,answers).length===0,expected);
  assert.equal(policy.scorePublishedFormResponse(schema,scoring,answers).complete,expected);
 };
 const sample={blood_status:'collected',stool_status:'not_collected'};
 complete('sample-collection-v1',sample,false);
 complete('sample-collection-v1',{...sample,sample_reason:'未留取',blood_ml:4},true);
 complete('sample-collection-v1',{...sample,sample_reason:'未留取',blood_ml:4,stool_g:2},false);
 const exam={pre_status:'not_assessed',pre_reason:'未检查',post_status:'not_applicable'};
 complete('ear-vitals-v1',exam,true);
 complete('ear-vitals-v1',{...exam,pre_sbp:100},false);
 const tcm=Object.fromEntries(Array.from({length:21},(_,i)=>['base_sx'+(i+1),'not_assessed']));
 Object.assign(tcm,{base_main_state:'assessed',base_other_state:'absent'});
 complete('tcm-baseline-v1',tcm,false);
 complete('tcm-baseline-v1',{...tcm,base_main:'合成主证'},true);
});
