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
