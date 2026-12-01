import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareOpportunityEvidence } from '../src/discovery-opportunity-evidence.js';
import { payloadInput } from '../server/hub-discovery/contract.mjs';

const firstUrl = 'https://example.org/registry';
const secondUrl = 'https://example.org/paper';
const checkedAt = '2026-11-29T00:00:00.000Z';
const now = '2026-12-01T00:00:00.000Z';
const validUntil = '2026-12-31T00:00:00.000Z';

test('two edited source rows remain separate and match the existing publication payload', () => {
  const evidence = prepareOpportunityEvidence([
    { label: ' 注册 ', url: firstUrl, checkedUrl: firstUrl, accessedAt: checkedAt, validUntil },
    { label: '论文', url: secondUrl },
    { label: '', url: '' },
  ], now);
  assert.deepEqual(evidence, [
    { label: '注册', url: firstUrl, accessedAt: checkedAt, validUntil },
    { label: '论文', url: secondUrl, accessedAt: now },
  ]);
  assert.deepEqual(payloadInput('opportunities', { title: '合成机会', summary: '', tags: [], evidence }).evidence, evidence);
});

test('an incomplete or unsafe row is rejected rather than silently dropped', () => {
  assert.throws(() => prepareOpportunityEvidence([{ label: '注册', url: '' }], now), /第 1 条/);
  assert.throws(() => prepareOpportunityEvidence([{ label: '', url: firstUrl }], now), /第 1 条/);
  assert.throws(() => prepareOpportunityEvidence([{ label: '论文', url: 'https://user@example.org/paper' }], now), /第 1 条/);
});

test('replacing a link records a new check without removing the old expiry', () => {
  assert.deepEqual(prepareOpportunityEvidence([
    { label: '更新', url: secondUrl, checkedUrl: firstUrl, accessedAt: checkedAt, validUntil },
  ], now), [{ label: '更新', url: secondUrl, accessedAt: now, validUntil }]);
});
