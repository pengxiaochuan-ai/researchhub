import {test} from 'node:test';
import assert from 'node:assert/strict';
import {designRequest,DESIGN_MODE} from './research-design.mjs';
import {routeSkillTask} from './skill-routing.mjs';
import {REVIEW} from './research-review-route.mjs';

const question='结合肝郁气滞证辨证结果、舌象、语音及 EEG 特征，探索针灸干预前后的多模态变化？';
const route=(text,enabled=false,extra={})=>routeSkillTask({
 text,context:{kind:'hub'},researchDesignEnabled:true,smartSearchEnabled:true,
 researchReviewEnabled:true,networkIntent:{schema:'hub-network-intent.v1',enabled},...extra
});

test('a proposed within-participant change question is design advice, even after a literature review',()=>{
 const previous={jobId:'j',taskPlan:{schema:REVIEW,plan:{topic:'针灸干预抑郁症',indexes:['europepmc']}}};
 for(const text of [question,'如何比较针刺治疗前后的舌图和语音变化？','想探讨电针前后脑电与舌象特征的变化。','如何评估干预前后多模态特征变化？']){
  assert.equal(designRequest(text),true,text);
  for(const enabled of [true,false]){
   const result=route(text,enabled,{previous});
   assert.equal(result.mode,DESIGN_MODE,text);
   assert.deepEqual(result.requiredTools,['hub_source_search']);
   assert.equal(result.scope,'read-only-design-fit');
   assert.equal(result.anchorQuestion,text);
  }
 }
});

test('do not turn personal data, article interpretation, search, calculations or treatment into an implicit design',()=>{
 for(const prefix of ['患者编号：AG-123，','张先生的病历，','研究编号：A，','仅查已审核资料，','仅在当前领域检索，','联网查找类似文献，','查最新进展，','请解读这篇文章，','请核对我上传的原始数据，','请计算效应量，','请判断疗效，','请根据我的症状给出治疗建议，','请生成方案，','根据本课题随访记录，','结合附件，','请翻译，','按既有数据分析，','请问我适合针灸吗？']){
  assert.equal(designRequest(prefix+question),false,prefix);
  assert.notEqual(route(prefix+question).mode,DESIGN_MODE,prefix);
 }
 for(const text of ['国内外关于肝郁气滞证的客观化研究发展到什么程度了？','结合我们课题组已有脑电设备能做什么研究？','针灸治疗前后多模态有何变化？','研究针灸干预前后多模态变化是否显著？']){
  assert.equal(designRequest(text),false,text);
 }
 assert.notEqual(route(question,false,{context:{kind:'article'}}).mode,DESIGN_MODE);
 assert.notEqual(route(question,false,{researchDesignEnabled:false}).mode,DESIGN_MODE);
});
test('longitudinal research proposals include alignment and pairing without an explicit change keyword',()=>{
 for(const text of ['比较针刺前后的舌图、录音和脑电，怎样设计一项配对研究？','失眠干预前后声音和脑电怎么对齐？']){
  assert.equal(route(text)?.mode,DESIGN_MODE);
  assert.notEqual(route('分析上传的被试数据，'+text)?.mode,DESIGN_MODE);
 }
});

const follow='前后差异和干预效果有什么区别？加入同病异证对照能解决什么？';
const prior={jobId:'previous',...route(question)};
test('only a topic-free methodology follow-up binds the Hub design proposal',()=>{
 for(const text of [follow,'如果只有前后两次测量，能说明干预有效吗？','同病异证对照和健康参照有什么区别？']){
  const result=route(text,true,{previous:prior});
  assert.equal(result.mode,DESIGN_MODE,text);
  assert.equal(result.anchorQuestion,question);
  assert.equal(result.previousJobId,prior.jobId);
  assert.deepEqual(result.requiredTools,['hub_source_search']);
  for(const previous of [undefined,{...prior,mode:'hub-smart-search'},{...prior,skillKey:null},{...prior,anchorQuestion:'根据我上传的资料，'+question}]){
   const separate=route(text,false,{previous});
   assert.equal(separate.anchorQuestion,text);
   assert.equal(separate.previousJobId,undefined);
  }
 }
});
test('methodological intent survives changing the population, task order and measurement vocabulary',()=>{
 for(const text of [
  '只有前后两次测量，就能说针灸有效吗？',
  '失眠干预前后声音和脑电怎么对齐？',
  '如何配对比较康复训练前后的握力与步速？',
  '手术前与手术后测量需要怎样对齐？',
  '慢阻肺康复基线与复查时的血氧和步速如何配对？',
  '研究设计中如何区分同病异证、健康参照与干预对照，并考虑辨证标签的同源偏倚？'
 ]){
  const result=route(text,true,{previous:prior});
  assert.equal(result.mode,DESIGN_MODE,text);
  assert.equal(result.anchorQuestion,text);
  assert.equal(result.previousJobId,undefined);
 }
});
test('do not reframe evidence, study conditions or personal decisions as design tasks',()=>{
 for(const prefix of ['结合本课题设备，','按我们已有脑电设备分析，','查找既有研究，','在本领域检索，','查证指南，','从这篇论文看，','请根据我的情况解释，','分析已采集的患者数据，','读取附件后，','病例资料中，','请计算本次变化，']){
  for(const text of [follow,'如何在研究设计中区分同病异证和健康对照？']){
   assert.equal(designRequest(prefix+text),false,prefix);
   assert.notEqual(route(prefix+text,false,{previous:prior}).mode,DESIGN_MODE,prefix);
  }
 }
 for(const text of ['针灸前后有效吗？','同病异证的最新进展如何？','如何判断这个患者干预前后是否显著？'])assert(!designRequest(text),text);
});

test('short comparisons build on the proposal, but personal outcomes do not become methods advice',()=>{
 for(const text of ['那没有对照组呢？','为什么还要加同期对照组？','做自身前后对比能够说明干预有效吗？','为什么配对并不能说明疗效？','要是不用健康对照，只比较同病异证可以吗？']){
  assert.equal(route(text,false,{previous:prior}).previousJobId,prior.jobId,text);
 }
 for(const text of ['我父亲干预前后症状改善说明药物有效吗？','这位患者配对观察能说明干预有效吗？','干预前后症状改善说明药物有效吗？']){
  assert.equal(designRequest(text),false,text);
 }
 for(const text of ['既然量表也用舌象判定证型，会不会存在同源偏倚？','同一人两次测量的可比性怎么保证？','如何判断前后变化来自药物还是自然恢复？']){
  assert.equal(designRequest(text),true,text);
 }
});

test('a stand-alone pairing question asks for methods, without authorizing any processing of records',async()=>{
 const {pairedAssociation,designFocus}=await import('./research-design.mjs');
 for(const q of [
  '训练前后步速增得多，耐力是不是也增得多？前后怎么测、数据怎么配对、该怎么分析？',
  '康复前后站立时间改善更多的人，平衡评分是否也提高更多？数据如何对齐？',
 ]){
  assert.equal(route(q,false).mode,DESIGN_MODE);
  assert.equal(pairedAssociation(q),true);
  assert.match(designFocus(q),/各指标.*测量|测量.*各指标/);
  assert.match(designFocus(q),/基线/);
 }
 for(const q of ['患者数据如何配对？','数据怎么配对？','康复前后数据怎么配对？','我上传了表格，训练前后怎么测，数据怎么配对？','分析这个患者的干预前后指标，数据如何对齐？','已采集病例的运动前后记录，数据如何配对？','本课题患者基线与复查，数据如何配对？','训练前后怎么测，数据怎么配对，并计算差异？']){
  assert.equal(designRequest(q),false,q);
 }
});

test('cohort follow-up windows and incomplete observations can describe a method question',async()=>{
 const {pairedAssociation,designFocus}=await import('./research-design.mjs');
 const ask='我们在同一批受试者训练前和第4周各测一次2分钟平衡测试和耐力评分，有的人第4周只测一项。想知道平衡改善更多的人耐力是不是也更好，数据该怎么整理和分析？';
 const other='同批参与者基线和第12周重复测量步速及评分，有缺测，数据如何整理并分析？';
 for(const q of [ask,other]){
  const result=route(q,true);
  assert.equal(result.mode,DESIGN_MODE);
  assert.equal(result.scope,'read-only-design-fit');
  assert.equal(result.anchorQuestion,q);
  assert.deepEqual(result.requiredTools,['hub_source_search']);
  assert.match(designFocus(q),/分别配对/);
 }
 assert(pairedAssociation(ask));
 for(const bad of ['分析我上传的表格。','查文献。','病历号。','请计算变化量。','这位患者。','私有原始资料。','第125489周。','得分23。','我父亲。','按本课题。','请读取下列数据。','我院病例。']){
  assert.equal(designRequest(bad+ask),false,bad);
 }
 assert.equal(designRequest('患者治疗前和第4周的实际症状，数据如何整理和分析？'),false);
});

test('daily lagged methods distinguish within-person effects from two-visit changes and do not authorize values',async()=>{
 const {designFocus,pairedObservation,acceptDesignOutput}=await import('./research-design.mjs');
 for(const q of ['每天随访运动时长和次日疲劳，个体内的关联怎么分析？','我们每日评估休息时间，第二天给精力评分（1分最差，9分最佳），同一个人比平时休息更多，如何分析？']){
  assert.equal(route(q).mode,DESIGN_MODE);
  assert.equal(pairedObservation(q),true);
  assert.match(designFocus(q),/次日.*个人均值/u);
  assert.doesNotMatch(designFocus(q),/基线与复评/);
  assert.throws(()=>acceptDesignOutput(JSON.stringify({summary:'变化了9分',options:[{}],examples:[],missing:[]}),[],q),/summary/);
 }
 for(const prefix of ['我院','我们病例','患者编号：','我们每天上传数据，','根据我的症状，','给我算一下，','招募50人，','编号A97，','仅在当前领域查，']){
  assert.equal(designRequest(prefix+'每日运动时长和次日疲劳，个体内怎么分析？'),false,prefix);
 }
});

test('the supplied scale direction is rendered in order even when a model omits it',async()=>{
 const {acceptDesignOutput}=await import('./research-design.mjs');
 const input={summary:'检查受试者内关联。',options:[{designId:'cohort',fit:'前一天的活动与第二天评分按同一个体配对。',bias:'当日状态可能影响行为。',controls:'控制时间趋势。',limits:'不能归因。',methodIds:['M6']}],examples:[],missing:[]};
 for(const legend of ['评分（1分最差、9分最佳）','评分（9分最佳，1分最差）']){
  const q='每日监测活动量和次日精力'+legend+'，个体内如何建模？';
  assert.match(acceptDesignOutput(JSON.stringify(input),[],q).text,/趋低.*最差.*趋高.*最佳/u);
  for(const summary of ['评分下降了9分','随访两天','增加两组','第二天测量了3次'])
   assert.throws(()=>acceptDesignOutput(JSON.stringify({...input,summary}),[],q),/DESIGN_OUTPUT_INVALID/);
 }
});

test('scheduled cohort alignment asks for methods, not access to individual records',async()=>{
 const {pairedObservation,designFocus,acceptDesignOutput}=await import('./research-design.mjs');
 const ask='我们每季度给同一批孩子测一次唾液里的致龋菌，有些孩子漏测了几次。牙检表上有每人的蛀牙数，怎么把记录配起来，看菌量下降后是不是更少长新蛀牙？';
 for(const q of [ask,'每月随访同批工人的夜班次数，有人漏测，如何将记录对齐，看夜班增加后下月工伤是否更多？','同一批学生每周测量活动量，怎样配对记录，看运动量增加后是否更少缺课？']){
  for(const enabled of [false,true]){
   const result=route(q,enabled);
   assert.equal(result.mode,DESIGN_MODE,q);
   assert.equal(result.scope,'read-only-design-fit');
   assert.deepEqual(result.requiredTools,['hub_source_search']);
  }
  assert(pairedObservation(q));
  assert.match(designFocus(q),/后续.*新增/u);
 }
 const proposal={summary:'考察按人匹配的后续变化。',options:[{designId:'cohort',fit:'需要明确的观察窗口。',bias:'缺测可能与结局有关。',controls:'核实时间顺序。',limits:'不能归因。',methodIds:['M6']}],examples:[],missing:[]};
 const {text}=acceptDesignOutput(JSON.stringify(proposal),[],ask);
 assert.match(text,/累计.*新增/u);
 assert.match(text,/漏测.*补零/u);
 assert.throws(()=>acceptDesignOutput(JSON.stringify({...proposal,summary:'风险下降了35%'}),[],ask));
 for(const bad of ['我的孩子，','请分析上传的表格。','调取资料。','个案编号，','请读取记录。','给我算一下。','患者姓名，','查找文献，','仅在当前领域查，','某名儿童，','我们医院，','患儿甲，','私有，','我的病历，','请计算，','患者编号A，','年龄9岁，','帮我匹配。','请导出。']){
  assert.notEqual(route(bad+ask).mode,DESIGN_MODE,bad);
 }
 for(const q of ['我们每季度测一次，怎么把记录配起来？','怎么把记录配起来？','每月给同一批孩子测量体重，帮我把记录配起来。',ask.replace('有些孩子','我的孩子'),ask.replace('记录','这份记录'),ask.replace('下降后','下降后我女儿')]){
  assert.notEqual(route(q).mode,DESIGN_MODE,q);
 }
});

test('only a missing prerequisite can be replaced by a fixed, disclosed nonnumeric question',async()=>{
 const {acceptDesignOutput}=await import('./research-design.mjs');
 const q='每月随访同批工人的夜班次数，有人漏测，如何将记录对齐，看夜班增加后下月工伤是否更多？';
 const base={summary:'观察随访中的关联。',options:[{designId:'cohort',fit:'观察暴露后结局。',bias:'注意失访。',controls:'按实际日期对齐。',limits:'不能归因。',methodIds:['M6']}],examples:[],missing:['请核实测量单位。','能否安排每隔12周复查特别指标？','请确认缺测原因。']};
 const check=(v=base)=>acceptDesignOutput(JSON.stringify(v),[],q);
 const a=check(),b=check({...base,missing:[base.missing[0],'能否安排每隔24周复查特别指标？',base.missing[2]]});
 assert.match(a.text,/请核实测量单位。[^]*访视[^]*数量无法核实[^]*请确认缺测原因。/);
 assert.doesNotMatch(a.text,/12周|特别指标/);
 assert.equal(a.text,b.text);
 assert.notEqual(a.validation.proposalHash,b.validation.proposalHash);
 assert.equal(a.validation.outputHash,b.validation.outputHash);
 assert.deepEqual(a,check());
 assert.throws(()=>check({...base,summary:'随访12周。'}),/quantity:summary/);
 for(const key of ['fit','bias','controls','limits']){
  assert.throws(()=>check({...base,options:[{...base.options[0],[key]:'随访12周。'}]}),/quantity:options/);
 }
 for(const item of ['该研究偏倚风险为低风险，随访12周。','证明有效，随访12周。','随访12周，参考M12。','随访12周 https://example.org/','患者编号：A123。','有效率90%。',null,{},'a'.repeat(701)]){
  assert.throws(()=>check({...base,missing:[base.missing[1],item]}),/INVALID:[a-z]+:missing.1:/);
 }
});
