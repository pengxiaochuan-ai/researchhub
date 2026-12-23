import test from 'node:test';
import assert from 'node:assert/strict';
import {buildExecutionCandidates,missingPreparationDetails,visitCandidates} from './execution-candidates.mjs';
import {
 normalizePreparationConfig,preparationBasis,preparationSummary,preparationRules,preparationPaths,
 nextPreparation,rebindPreparation,assertPreparationIdle
} from '../../scripts/research-execution-preparation-contract.mjs';

function plan(contentMd='## 候选研究设计\n比较两组随访的评分变化',changes={}){
 const pico={question:'两种条件下观测评分有何差异？',p:'合成研究人群',i:'条件甲',c:'条件乙',o:'观察评分的变化，测量工具待确认',...changes};
 return {a:{id:'draft',currentVersionNo:5},block:{stage:'protocol_draft',pico,confirmation:{hash:'confirmed'},sources:[]},v:{contentMd}};
}

test('saved and confirmed plan only, deterministic, no source mutation or invented values',()=>{
 const original=plan(),copy=structuredClone(original);
 const result=buildExecutionCandidates(original),{config,visitOrigin,sourceVersion}=result;
 assert.deepEqual(result,buildExecutionCandidates(original));assert.deepEqual(original,copy);
 assert.equal(sourceVersion,5);assert.equal(visitOrigin,'suggested');
 for(const v of config.visits)assert.deepEqual([v.targetDayOffset,v.windowBeforeDays,v.windowAfterDays],[null,null,null]);
 assert.equal(config.collection.population,original.block.pico.p);
 assert.equal(config.statistics.objective,original.block.pico.question);
 assert.match(config.statistics.comparison,/配对/);assert.equal(config.collection.instrument,'');assert.equal(config.statistics.method,'');
 assert.deepEqual(config.form.schema.fields[0].options.map(o=>o.label),['条件甲','条件乙']);
 const field=config.form.schema.fields.find(f=>f.key===config.mappings[0].fieldKey);
 assert.equal(field.type,'number');assert(!('min' in field||'max' in field));
 assert.equal(config.mappings[0].outcomeKey,config.outcomes[0].key);
 assert.deepEqual(config.mappings[0].visitKeys,config.visits.map(v=>v.key));
 assert.equal(config.outcomes[0].label,'观察评分的变化');
 for(const mutate of [p=>delete p.block.confirmation,p=>p.block.stage='pico',p=>p.block.pico.p=' ',p=>p.v.contentMd='']){
  const p=plan();mutate(p);assert.equal(buildExecutionCandidates(p),null);
 }
});

test('explicit visits and dedicated sections use only saved detail, not duration or evidence',()=>{
 const body='## 访视计划\r\n- V1 基线（第0周）\r\n- V2 复评(第14天)\r\n- V3 评估（4周）\r\n- V4 末访（第8周）\r\n## 统计分析计划\r\n核对配对后的差值分布\r\n## 数据采集要求\r\n记录工具版本与未测原因';
 const {visitOrigin,config}=buildExecutionCandidates(plan(body));
 assert.equal(visitOrigin,'protocol');assert.deepEqual(config.visits.map(v=>v.targetDayOffset),[0,14,28,56]);
 assert.equal(config.visits[0].windowBeforeDays,null);
 assert.equal(config.statistics.comparison,'核对配对后的差值分布');assert.equal(config.collection.procedure,'记录工具版本与未测原因');
 assert.equal(visitCandidates('计划研究8周\nV1 示例（第2周）'),null);
 assert.equal(visitCandidates('~~~\n## 访视表\nV1 测量（第2周）\n~~~'),null);
});

test('five explicit visits survive candidate generation, mapping and saving without merging same-day visits',()=>{
 const p=plan('## 访视安排\nV1 筛选（第0天）\nV2 基线（第0周）\nV3 复查（第4周）\nV4 治疗结束（第8周）\nV5 随访（第20周）');
 const {visitOrigin,config}=buildExecutionCandidates(p);
 assert.equal(visitOrigin,'protocol');
 const saved=nextPreparation({config,basis:preparationBasis(p),baseVersionNo:5});
 assert.deepEqual(saved.config.visits.map(v=>v.targetDayOffset),[0,0,28,56,140]);
 assert.deepEqual(saved.config.mappings[0].visitKeys,['v1','v2','v3','v4','v5']);
});

test('ambiguous, descending, unconfirmed or oversized schedules never result in partial dates',()=>{
 for(const lines of ['V1 示例（第8周）','V1 基线（第1天）\nV3 末访（第8周）','V1 基线（第1天）\nV2 末访（第0天）','V1 末访（第999周）','V1 复查（第1天）\n## 访视表\nV1 随访（第2天）','V1 基线（第0天）\nV2 中期（第1天）\nV3 复评（第2天）\nV4 末访（第3天）\nV5 延伸（第4天）\nV6 延伸（第5天）']){
  const {visitOrigin,config}=buildExecutionCandidates(plan('## 访视表\n'+lines));
  assert.equal(visitOrigin,'verify');assert(config.visits.every(v=>v.targetDayOffset===null));
 }
});

test('cross-sectional study without control avoids artificial arms and paired comparison',()=>{
 const {config}=buildExecutionCandidates(plan('## 研究设计\n横断面研究',{c:'无对照组',o:'职业分类'}));
 assert.equal(config.visits.length,1);assert(!config.form.schema.fields.some(f=>f.key==='group'));
 assert.equal(config.form.schema.fields.find(f=>f.key==='observation').type,'text');
 assert.doesNotMatch(JSON.stringify(config.statistics),/组间|分组|配对/);
});

test('details stay paired, bounded and strict, legacy configuration stays intact',()=>{
 const {config}=buildExecutionCandidates(plan());
 const {collection,statistics,...legacy}=config;
 assert.deepEqual(normalizePreparationConfig(legacy),legacy);
 assert.throws(()=>normalizePreparationConfig({...legacy,collection}));
 assert.throws(()=>normalizePreparationConfig({...legacy,statistics}));
 assert.throws(()=>normalizePreparationConfig({...config,statistics:{...statistics,method:'a'.repeat(1001)}}));
 assert.throws(()=>normalizePreparationConfig({...config,statistics:{...statistics,approved:true}}));
 const findings=preparationRules(config,'current').findings;
 for(const key of ['R08','R09'])assert(findings.some(f=>f.ruleKey===key&&preparationPaths(config).includes(f.targetPaths[0])));
 assert(!preparationRules(legacy,'current').findings.some(f=>['R08','R09'].includes(f.ruleKey)));
});

test('upstream changes require rebinding, preserving manual edits and stale history',async()=>{
 const p=plan(),{config}=buildExecutionCandidates(p);
 config.collection.quality='研究者已修订';
 const b=nextPreparation({config,basis:preparationBasis(p),baseVersionNo:5});
 const root={...p.block,executionPreparation:b};
 assert.equal(preparationSummary(root,6).status,'current');
 assert.equal(preparationSummary(root,7).status,'stale');
 const updated=plan('修订方案');updated.a.currentVersionNo=7;
 const rebound=rebindPreparation({block:b,basis:preparationBasis(updated),rootVersion:7});
 assert.equal(rebound.config.collection.quality,config.collection.quality);assert.equal(rebound.basis.versionNo,7);
 assert.equal(b.basis.versionNo,5);assert.equal(preparationSummary({...root,executionPreparation:rebound},8).status,'current');
 await assert.rejects(assertPreparationIdle({...p,block:{...root,pending:{jobId:'pending'}}},async id=>({id,status:'processing'})));
});

test('supplement offers only absent sections and cannot replace a legacy CRF',()=>{
 const p=plan(),{config}=buildExecutionCandidates(p);
 assert.equal(missingPreparationDetails(p,config),null);
 const {collection,statistics,...old}=config;
 old.form.name='本人原表';old.visits[0].targetDayOffset=6;
 const extra=missingPreparationDetails(p,old);
 assert.deepEqual(extra,{collection,statistics});
 const combined=normalizePreparationConfig({...old,...extra});
 assert.deepEqual(combined.form,old.form);assert.deepEqual(combined.visits,old.visits);
 assert.equal(old.collection,undefined);
});
