import test from 'node:test';
import assert from 'node:assert/strict';
import {direct,runtime} from '../wp02/test-support.mjs';
import {sql} from './search-projection.mjs';
import {classificationValuesSql} from './publication-filter-sql.mjs';
import {projectClassification,extractClassification} from './publication-classification.mjs';

test('approved Chinese trial, review and observational text uses the same rules for details and SQL counts',async()=>{
 const title='针刺治疗失眠的临床疗效',abstract='目的 探讨疗效。方法 将80例患者按随机数字表法分为治疗组和对照组。结果 略。';
 const original=[
  [title,abstract,'original','rct'],['针灸治疗抑郁的研究进展',abstract,'review',null],
  [title,'方法：开展横断面调查。','original','crossSectional'],
  [title,'资料与方法：采用前瞻性队列研究。','original','cohort'],
  [title,'方法：病例对照研究。','original','caseControl'],
  [title,'方法 回顾性分析患者的临床资料。','original',null],
  ['随机试验研究方案',abstract,'other',null],
  ['针刺治疗抑郁症的系统评价',abstract,'systematic',null],
  [title,'方法：将30只大鼠随机分为模型组和对照组。',null,null],
  [title,'方法：既往研究将40例患者随机分为治疗组和对照组。',null,null],
  [title,'方法：非随机分组，将患者分为观察组和对照组。',null,null],
  [title,'方法：随机抽取患者90例。',null,null],
  [title,'背景：20例患者随机分为治疗组和对照组。方法：未知。',null,null],
  [title,'方法：将70例患者随机分为甲组和乙组。',null,null]
 ];
 const rows=original.map(([title,abstract,type,design],id)=>{
   const classification=extractClassification({title,abstract,sourceHash:'source'});
   const projected=projectClassification(classification,{title,abstract,sourceHash:'source'});
   assert.deepEqual(projected.values.types,type?[type]:[],title+abstract);
   assert.deepEqual(projected.values.designs,design?[design]:[],title+abstract);
   for(const claim of projected.claims)assert(({title,abstract})[claim.field].includes(claim.quote));
   return {id,title,abstract,classification,hash:'source',expected:projected.values};
 });
 for(const record of [{...rows[0],id:100,hash:'wrong'},{...rows[0],id:101,abstract:null}]){
  record.expected=projectClassification(record.classification,{title,abstract:record.abstract,sourceHash:record.hash}).values;
  assert.deepEqual(record.expected.designs,[]);assert.deepEqual(record.expected.types,[]);rows.push(record);
 }
 const values=classificationValuesSql(sql`x.classification`,sql`x.hash`,sql`x.title`,sql`x.abstract`);
 const query=sql`SELECT x.id,${values} AS facets FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
   AS x(id int,title text,abstract text,classification jsonb,hash text) ORDER BY x.id`;
 const results=await direct(async db=>{
   await db.$executeRaw`SELECT set_config('app.tenant_id',${runtime.ids.tenant},true)`;
   return db.$queryRawUnsafe(query.text,...query.values);
 });
 assert.equal(results.length,rows.length);
 for(const row of results){const expected=rows.find(x=>x.id===row.id).expected;for(const key in expected)assert.deepEqual(row.facets[key].sort(),expected[key].sort());}
});
