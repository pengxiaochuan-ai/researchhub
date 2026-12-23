import test from 'node:test';
import assert from 'node:assert/strict';
import {answerInput, displayAnswer, fieldErrors, schemaFields} from '../../src/formal-capture-session.js';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createResearchFormPolicy} from './form-policy.mjs';
import {visitGad7} from './visit-gad7.mjs';

const {load} = runtimeDependencies();
const policy = createResearchFormPolicy(Object.fromEntries(
  ['normalizeFormSchema', 'normalizeAndValidateAnswers', 'scorePublishedFormResponse']
    .map(name => [name, load('study-operations/study-forms-policy', name)])
));
const {schema, scoring} = visitGad7;
const score = answers => policy.scorePublishedFormResponse(schema, scoring, answers);
const values = (...numbers) => Object.fromEntries(numbers.map((n, i) => ['gad7_q' + (i + 1), n]));

test('GAD-7 uses the seven-row Chinese appendix and the PHQ/GAD scoring manual', () => {
  assert.equal(visitGad7.key, 'gad7-zh-v1');
  assert.equal(visitGad7.indexId, 'T016');
  assert.deepEqual(visitGad7.allowedCaptureModes, ['researcher', 'patient_h5']);
  assert.equal(visitGad7.source.sha256, '029346767895381ccb3fe9429f4e12747782dea686fb51b000e386296870bcc8');
  assert.equal(visitGad7.source.manualSha256, '6ed2f00f97e438c1168cd702d38d31fc923031445c720653005f138aa424228a');
  assert.match(visitGad7.source.section, /69页附表2/);
  assert.equal(schema.presentation.recallPeriodPrompt, '在过去2周内，您有多少时间受下列问题困扰？');
  assert.match(schema.presentation.attribution, /Spitzer.*Williams.*Kroenke/);
  assert.deepEqual(policy.normalizeFormSchema(schema), schema);
  assert.deepEqual(schemaFields(schema), schema.fields);
  assert.equal(schema.fields.length, 7);
  for (const [i, field] of schema.fields.entries()) {
    assert.equal(field.key, 'gad7_q' + (i + 1));
    assert.equal(field.type, 'integer');
    assert.equal(field.required, true);
    assert.equal(field.score, true);
    assert.deepEqual(field.choices.map(item => item.value), [0, 1, 2, 3]);
    assert.deepEqual(field.choices.map(item => item.label), ['完全不会', '有几天', '一半以上时间', '几乎每天']);
  }
});

test('complete GAD-7 scores retain 0, 21 and a mixed total without a clinical label', () => {
  for (const [answers, total] of [
    [values(0, 0, 0, 0, 0, 0, 0), 0],
    [values(3, 3, 3, 3, 3, 3, 3), 21],
    [values(0, 1, 2, 3, 0, 1, 3), 10]
  ]) {
    const result = score(answers);
    assert.equal(result.algorithm, 'numeric-sum-v1');
    assert.equal(result.total, total);
    assert.equal(result.complete, true);
    assert.equal(result.scoredCount, 7);
    assert.equal(result.diagnosis, undefined);
    assert.equal(result.classification, undefined);
  }
});

test('a missing answer remains missing on capture, review and scoring', () => {
  const first = schema.fields[0];
  const answers = answerInput(values(2, 2, 2, 2, 2, 2, 2), first, '0');
  assert.equal(answers.gad7_q1, 0);
  assert.equal(displayAnswer(answers.gad7_q1, first), '完全不会');
  const cleared = answerInput(answers, first, '');
  assert.equal(displayAnswer(cleared.gad7_q1, first), '未填写');
  for (const partial of [cleared, {...cleared, gad7_q1: null}, {...cleared, gad7_q1: ''}]) {
    assert.deepEqual(fieldErrors(schema.fields, partial).map(issue => issue.key), ['gad7_q1']);
    const result = score(partial);
    assert.equal(result.complete, false);
    assert.equal(result.total, null);
    assert.equal(result.missingRequired, 1);
  }
  for (const invalid of [-1, 4, 0.5, '1', true]) {
    assert.throws(() => score({...answers, gad7_q1: invalid}), /FORM_ANSWER_(OUT_OF_RANGE|INVALID_TYPE)/);
  }
  assert.throws(() => score({...answers, gad7_q8: 0}), /UNKNOWN_FIELD/);
});
