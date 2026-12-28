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

const four='## 访视计划\nV1 基线（第0周）\nV2 复评（第2周）\nV3 中期（第4周）\nV4 末访（第8周）\n';
const eeg='静息态 EEG 频带功率变化';
const candidateFor=(description,o=eeg)=>buildExecutionCandidates(plan(four+'## 采集要求\n'+description,{o})).config;

test('an explicit EEG schedule applies only to that outcome, retaining all study visits and submitted details',async()=>{
 const {crfChoices,crfSelection}=await import('../../src/crf-submission.js');
 const body='EEG 仅在 V1、V4 采集。\n舌象在 V1、V3、V4 采集。\n## 结局操作定义\n静息态 EEG 频带功率\n## 结局单位\nμV²\n## 评估工具与版本\n脑电采集协议第 2 版\n## 统计分析计划\n按受试者核对配对数据。\n## 主要时点、方法与参数\n按 V4 减 V1 计算个体差值并作描述统计。\n## 缺失处理\n未完成两次测量时不计入差值。';
 const c=candidateFor(body);
 assert.deepEqual(c.visits.map(v=>v.targetDayOffset),[0,14,28,56]);
 assert.deepEqual(c.mappings[0].visitKeys,['v1','v4']);
 assert.equal(c.outcomes[0].definition,'静息态 EEG 频带功率');
 assert.equal(c.form.schema.fields.find(f=>f.key===c.mappings[0].fieldKey).type,'number');
 assert.equal(c.outcomes[0].unit,'μV²');assert.equal(c.mappings[0].unit,c.outcomes[0].unit);
 assert.equal(c.collection.instrument,'脑电采集协议第 2 版');
 assert.equal(c.statistics.method,'按 V4 减 V1 计算个体差值并作描述统计。');
 assert.equal(c.statistics.missing,'未完成两次测量时不计入差值。');
 const saved=nextPreparation({config:c,basis:preparationBasis(plan(four+'## 采集要求\n'+body,{o:eeg})),baseVersionNo:5});
 const [choice]=crfChoices(saved.config);
 assert.deepEqual(choice.visits.map(v=>v.key),['v1','v4']);
 assert.equal(crfSelection(choice,'v3'),null);assert.equal(crfSelection(choice,'v4').visitKey,'v4');
 assert.deepEqual(candidateFor('EEG：V1、V4','PHQ-9 评分变化').mappings[0].visitKeys,['v1','v2','v3','v4']);
});

test('EEG schedule is bound to explicit slots, not a preset pair or a duration',()=>{
 for(const [phrase,expected] of [
  ['- EEG：V1、V4',['v1','v4']],['EEG（主模态）：V1、V4',['v1','v4']],['EEG 仅 V1 和 V4',['v1','v4']],['脑电（EEG）：v1/v3',['v1','v3']],
  ['V2、V4 采集 EEG',['v2','v4']],['静息态脑电在 V1、V3、V4 采集',['v1','v3','v4']],['EEG 仅在 V3 采集',['v3']]
 ]){
  const c=candidateFor(phrase,'脑电频带功率变化');
  assert.deepEqual(c.mappings[0].visitKeys,expected,phrase);
  assert.equal(c.collection.instrument,'');assert.equal(c.statistics.method,'');
  if(expected.length===1)assert.doesNotMatch(c.statistics.comparison,/配对/);
 }
});

test('EEG missing or ambiguous visits stay unselected and remain an explicit manual issue',async()=>{
 const {crfChoices}=await import('../../src/crf-submission.js');
 for(const [description,o] of [
  ['EEG：V1、V2','EEG 与 PHQ-9 评分变化'],['EEG：V1 和 V4','舌象、语音及脑电变化'],
  ['EEG：V1、V4','EEG/fMRI 功能连接'],['EEG：V1、V4 或 V2'],['EEG：V1、V6'],['EEG V1、V1'],['EEG 在 V1 至 V4 采集'],
  ['EEG：V1、V4（待确认）'],['示例：EEG V1、V4'],['> EEG：V1、V4'],['不安排 EEG V1、V4'],['EEG V1、V4\nEEG V2、V3'],
  ['EEG V1、V4\n## 数据采集要求\nEEG V2、V3'],['## 参考文献\nEEG V1、V4'],['~~~\nEEG V1、V4\n~~~'],
  ['EEG、舌图：V1、V4'],['舌象 V1、V4'],['EEG 采集规则以另附说明为准']
 ]){
  const c=candidateFor(description,o);
  assert.deepEqual(c.mappings[0].visitKeys,[],description);
  assert.match(c.collection.procedure,/待核对/);assert.doesNotMatch(c.statistics.comparison,/配对/);
  assert(preparationRules(c,'current').findings.some(f=>f.ruleKey==='R03'));
  assert.deepEqual(crfChoices(c),[]);
 }
 const c=buildExecutionCandidates(plan('## 采集要求\nEEG V1、V4',{o:eeg})).config;
 assert.deepEqual(c.mappings[0].visitKeys,[]);
});

test('empty, duplicate and unconfirmed detail headings cannot silently settle candidate fields',()=>{
 const c=candidateFor('EEG V1、V4\n## 结局单位\n单位待确认\n## 评估工具与版本\n甲\n## 评估工具与版本\n乙\n## 主要时点、方法与参数\n例如 V1、V4 做配对分析');
 assert.equal(c.outcomes[0].unit,'');assert.equal(c.collection.instrument,'');assert.equal(c.statistics.method,'');
 assert.match(c.statistics.comparison,/V1.*V4/);
 assert.doesNotMatch(c.statistics.comparison,/多次随访/);
});

test('a conflicting statistical timepoint never changes the EEG collection schedule or preselects a method',()=>{
 const c=candidateFor('EEG 采集时点：V1、V4。\n## 主要时点、方法与参数\n以 V2 与 V1 作对照。',eeg+'。');
 assert.deepEqual(c.mappings[0].visitKeys,['v1','v4']);
 assert.equal(c.statistics.method,'');
 assert.match(c.statistics.comparison,/核对结局与访视映射/);
 assert(preparationRules(c,'current').findings.some(f=>f.ruleKey==='R09'));
});

test('S11 retains the full parenthesized PICO outcome in the candidate, CRF and saved preparation',()=>{
 const o='抑郁症状较基线的变化（合成演练拟定结局，量表版本与时点待确认）';
 const source=plan(undefined,{o}), {config}=buildExecutionCandidates(source);
 assert.equal(config.outcomes[0].label,o);
 assert.equal(config.form.name,o+'评估表');
 assert.equal(config.form.schema.fields.find(f=>f.key==='observation').label,o+' · 本次观测值');
 assert.equal(config.collection.instrument,'');
 const saved=nextPreparation({config,basis:preparationBasis(source),baseVersionNo:5});
 assert.equal(saved.config.outcomes[0].label,o);
 assert.equal(source.block.pico.o,o);
});

test('only top-level metadata ends a PICO label, preserving nested notes and parallel outcomes',()=>{
 for(const [label,suffix] of [
  ['睡眠评分(自评，测量工具待确认)；活动时长','，评估时点待确认'],
  ['症状评分（合成(初访；待确认)，具体版本待定）、睡眠质量','。测量工具待确认'],
  ['主结局：症状评分；次要结局：睡眠评分（自评。评估时点待定）','；量表版本待确认'],
  ['疼痛评分，睡眠时长、活动能力','\n具体内容待确认'],
  ['评分变化','，待确认采用哪份工具']
 ]){
  const {config}=buildExecutionCandidates(plan(undefined,{o:label+suffix}));
  assert.deepEqual(config.outcomes.map(x=>x.label),[label]);
 }
 const combined='睡眠评分（自评，量表版本待确认）及静息态 EEG 频带功率变化';
 const c=candidateFor('EEG：V1、V4',combined);
 assert.equal(c.outcomes[0].label,combined);
 assert.deepEqual(c.mappings[0].visitKeys,[]);
 assert(preparationRules(c,'current').findings.some(f=>f.ruleKey==='R03'));
});
const recognition={question:'多模态指标能否区分目标证候？',i:'语音与脑电联合特征',c:'同病异证比较，健康人仅作参照',o:'对照独立辨证结果的判别能力与校准表现'};
const schedule='## 访视安排\nV1 基线（第0周）\nV2 随访（第2周）\n';
const labels='## 参照判定\n目标证候：甲证\n其他证候：乙证\n参照人群：健康对照';
const prepared=body=>buildExecutionCandidates(plan(schedule+body,recognition)).config;
test('recognition outcomes are cohort statistics, never patient entries or intervention arms',()=>{
 const a=prepared(labels+'\n## 参照判定访视\nV1、V2');
 assert.equal(a.form.schema.fields.some(f=>f.key==='group'),false);
 const ref=a.form.schema.fields.find(f=>f.key==='reference');
 assert.deepEqual(ref.options.map(x=>x.label),['甲证','乙证','健康对照（仅参照）']);
 assert.equal(ref.options.at(-1).value,'baseline_only');
 assert.deepEqual(a.mappings[0].visitKeys,['v1','v2']);
 assert.equal(a.mappings[0].fieldKey,ref.key);
 assert(!JSON.stringify(a.form).includes('判别能力'));
 assert(a.statistics.objective.includes(recognition.question));
 assert(a.statistics.comparison.includes(recognition.o));
});
test('withhold ambiguous reference groups or unverified timepoints and keep ordinary candidates unchanged',()=>{
 for(const body of ['',labels+'\n'+labels,labels.replace('乙证','甲证'),labels.replace('甲证','示例'),labels.replace('乙证','待定'),labels+'\n不设对照']){
  const c=prepared(body);
  assert(!c.form.schema.fields.some(f=>f.key==='group'||f.type==='select'));
  assert.equal(c.mappings[0].visitKeys.length,0);
 }
 for(const v of ['V1、V3','V1、V1','非V2','V1至V2','V1\n## 参照判定访视\nV2'])assert.deepEqual(prepared(labels+'\n## 参照判定访视\n'+v).mappings[0].visitKeys,[]);
 assert.equal(buildExecutionCandidates(plan(labels)).config.form.schema.fields[0].key,'group');
});
