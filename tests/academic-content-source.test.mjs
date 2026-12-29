import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseSource,sourceKind,sourceFields} from '../src/academic-content-source.js';
import {normalizeDraft} from '../server/academic-content/contract.mjs';
import {validatePublication} from '../server/academic-content/policy.mjs';

const base=normalizeDraft({type:'news',title:'合成通知',body:'仅用于测试',audience:'members',resources:[]});
test('a new draft cannot implicitly assert original authorship',()=>{
 assert.equal(sourceKind(base),'');
 assert.throws(()=>validatePublication(base));
 assert.throws(()=>chooseSource(base,''));
 const selected=normalizeDraft(chooseSource(base,'original'));
 assert.equal(sourceKind(selected),'original');
 assert.equal(selected.audience,'members');
 assert.doesNotThrow(()=>validatePublication(selected));
 assert.throws(()=>validatePublication(chooseSource(selected,'other')));
});
test('explicit source selection preserves manual provenance and never grants resource rights',()=>{
 const other={...base,source:'合作方',rights:'活动授权说明',sourceUrl:'https://example.org/article'};
 const original=chooseSource(other,'original');
 assert.equal(sourceKind(other),'other');
 assert.equal(original.sourceUrl,'');
 assert.deepEqual(chooseSource(original,'other',sourceFields(other)),other);
 assert.equal(sourceKind({...original,rights:'单独许可'}),'other');
 assert.equal(sourceKind({...original,sourceUrl:other.sourceUrl}),'other');
 assert.throws(()=>validatePublication({...original,resources:[{rights:''}]}));
});
