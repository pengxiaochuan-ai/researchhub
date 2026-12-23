import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeDependencies} from '../research-runtime/dependencies.mjs';
import {createResearchFormAdapter} from './form-core-adapter.mjs';
import {fieldErrors,displayScore,schemaFields} from '../../src/formal-capture-session.js';
import {ratingSheets} from './visit-rating-sheets.mjs';
import {visitResults} from './visit-results.mjs';

const {policy}=createResearchFormAdapter(runtimeDependencies());
const score=(form,answers)=>policy.scorePublishedFormResponse(form.schema,form.scoring,answers);
const values=(form,value)=>Object.fromEntries(form.schema.fields.map((f,i)=>[f.key,typeof value==='function'?value(f,i):value]));
test('staff ratings accept only fixed answer domains and complete item sets. No answers are inferred',()=>{
 for(const sheet of ratingSheets){
  assert.deepEqual(sheet.allowedCaptureModes,['researcher']);
  assert.deepEqual(schemaFields(sheet.schema),sheet.schema.fields);
  const blank=score(sheet,{});
  assert.equal(blank.total,null);assert.equal(blank.complete,false);
  const invalid=values(sheet,0);
  invalid[sheet.schema.fields[0].key]=5;
  assert.throws(()=>score(sheet,invalid),/OUT_OF_RANGE/);
  const changed=structuredClone(sheet);
  changed.schema.fields[0].label='wrong';
  assert.throws(()=>score(changed,{}),/SOURCE_MISMATCH/);
 }
});
test('HAMD-17 unassessed weight is distinct from zero, missing or three points',()=>{
 const f=ratingSheets[0],zero=values(f,0);
 assert.equal(score(f,zero).total,0);
 assert.equal(score(f,values(f,field=>field.key==='hamd17_raw_16'?2:field.max)).total,52);
 const raw={...zero,hamd17_raw_16:3},partial=score(f,raw);
 assert.equal(partial.complete,true);assert.equal(partial.scoreComplete,false);assert.equal(partial.total,null);
 assert.match(displayScore(partial),/未评估/);assert.equal(raw.hamd17_raw_16,3);
 delete raw.hamd17_raw_1;
 assert.equal(score(f,raw).complete,false);
});
test('HAMA-14 range; CES-D raw response order preserved through positive item reversal',()=>{
 const [,f,c]=ratingSheets;
 assert.equal(score(f,values(f,4)).total,56);
 assert.equal(score(c,values(c,0)).total,12);
 const positive=[4,8,12,16],raw=values(c,(_,i)=>positive.includes(i+1)?3:0);
 assert.equal(score(c,raw).total,0);assert.equal(raw.cesd_raw_4,3);
 assert.equal(score(c,values(c,(_,i)=>positive.includes(i+1)?0:3)).total,60);
 delete raw.cesd_raw_8;
 assert.equal(score(c,raw).total,null);
});
test('recording external results: never auto-score, never convert missing data to zero',()=>{
 for(const form of visitResults){
  const field=form.schema.fields.find(f=>f.visitResult);
  const reason=field.visitResult+'_missing';
  for(const [input,expected] of [[{},false],[{[reason]:'  '},false],[{[reason]:'未完成'},true],[{[field.key]:field.min??0,[reason]:'未完成'},false]]){
   const result=score(form,input);
   assert.equal(result.complete,expected,form.key);
   assert.equal(result.total,null);assert.equal(result.algorithm,null);
   assert.equal(fieldErrors(form.schema.fields,input).length===0,expected);
  }
  if(field.max!==undefined)assert.throws(()=>score(form,{[field.key]:field.max+1}),/OUT_OF_RANGE/);
 }
});
test('pair PGIC and EQ metadata, check item totals and preserve legitimate zeros',()=>{
 const ok=(key,answers)=>score(visitResults.find(f=>f.key===key+'-record-v1'),answers).complete;
 assert(!ok('pgic',{pgic_result:1}));
 assert(ok('pgic',{pgic_result:1,pgic_option:'原表选项'}));
 assert(!ok('eq5d5l',{eq5d5l_result:-0.1}));
 assert(ok('eq5d5l',{eq5d5l_result:-0.1,eq5d5l_set:'合成版本'}));
 assert(ok('cesd',{cesd_result:0}));
 for(const n of [17,24]){
  const code='hamd'+n;
  const raw=Object.fromEntries(Array.from({length:n},(_,i)=>[code+'_item_'+(i+1),1]));
  assert(!ok(code,{...raw,[code+'_result']:0}));
  assert(ok(code,{...raw,[code+'_result']:n}));
  delete raw[code+'_item_4'];
  assert(!ok(code,{...raw,[code+'_result']:n}));
  assert(ok(code,{...raw,[code+'_missing']:'原表第4项缺失'}));
 }
});
