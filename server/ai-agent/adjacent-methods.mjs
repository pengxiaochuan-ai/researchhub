import {actualMeasurement,evidenceFields} from './syndrome-evidence.mjs';
import {measurementLabels,abstractSentences} from './syndrome-measures.mjs';

// This broader search only tests novelty of a method. It cannot contribute
// cases or diagnoses to the original syndrome-specific evidence set.
const excluded=/\b(?:retract(?:ed|ion)|withdrawn|protocols?|reviews?|meta-analysis|editorial|commentary|mice|mouse|murine|rats?|rodents?|animals?|in vitro|preclinical)\b|撤稿|撤回|研究方案|综述|动物实验|小鼠|大鼠/i;
const unsupported=/\b(?:no|not|never|without|neither|unvalidated|previously|earlier|prior|literature|other studies|studies have|widely|commonly|typically|historically|has been used|propos\w*|recommend\w*|needed|required|to be validated|planned|aiming|prospect|failed to|lack(?:s|ed|ing)?|remains? to be|to determine whether|to assess whether)\b|未(?:能|见|做|经|行|在|采用|使用|开展|验证|测量|发现|观察)|没有|不曾|无显著|既往|其他研究|文献报道|尚待|有待|拟进行|建议|需(?:要|进行)/i;
// An instrument such as the Hamilton Depression Scale can be used in
// unrelated populations. Its name is not an inclusion diagnosis.
function confirmsGroup({quote,mentions}){
 if(/\b(?:excluded|screened for|at risk of|history of)\b|排除|筛查/i.test(quote))return false;
 if(mentions[0]!=='抑郁相关人群')return true;
 return /\b(?:depressive disorder|major depression|MDD|depressive episode|(?:patients?|participants?|subjects?|outpatients?|cohort) (?:diagnosed )?with (?:\w+ ){0,5}depression(?! (?:scale|score|inventory|symptoms?))|depression (?:patients?|participants?|cohort|group))\b|抑郁症患者|抑郁障碍患者|确诊(?:为)?抑郁症/i.test(quote);
}
const observedMethod=/\b(?:underwent|recorded|measured|collected|assessed|acquired|obtained|detected|performed|using|used|applied|examined|analyzed|analysed|analyses revealed|showed|identified|classified|distinguished|discriminated)\b|采集|接受|测量|检测|应用|采用|使用|记录|结果显示/i;
const outside=/\b(?:was|were|been|we)\s+(?:externally validated|validated (?:in|using|on|at) (?:an independent|(?:data from )?(?:the )?(?:remaining|other|held[- ]out|external) (?:[\w-]+ )?(?:cent(?:er|re)s?|sites?|hospitals?)))\b|\bexternal validation (?:was |has been )(?:performed|conducted)\b|在独立(?:样本|中心).{0,18}验证|完成外部验证/i;
const recognizedResult=/\b(?:distinguished between|correctly classified|achieved|revealed|demonstrated|test[- ]retest reliability was|repeatability was|accuracy was)\b|重测信度为|重复测量信度为|准确率为|区分了/i;
const crossDisease=/\b(?:distinguished|differentiated|discriminated|classified)\b.{0,220}\b(?:other disorders|other diseases|bipolar disorder|schizophrenia)\b|鉴别.{0,60}(?:其他疾病|双相障碍|精神分裂症)/i;
// Only describe endpoints present in the selected result sentence. Do not
// infer improvement, causality or effect size from an outcome name.
const endpoints=[
 ['分类鉴别',/\b(?:distinguished|discriminated|differentiated|classification accuracy|outperformed)\b|分类准确率|区分了/i],
 ['脑区激活',/\bactivation\b|脑区激活/i],
 ['功能连接',/\bfunctional connectivity\b|功能连接/i],
 ['重测信度',/\b(?:test[- ]retest reliability|repeatability)\b|重测信度/i],
 ['抑郁症状评分',/\b(?:HAMD|HAM-D|HDRS|SDS|PHQ[- ]?9)\b|抑郁量表/i]
];
const designs={
 external:'外部验证',
 change:'纵向变化评估',
 repeat:'重复测量稳定性研究',
 incremental:'联合测量增益比较'
};

export function adjacentEvidence(source,basis){
 if(source?.coverage!=='abstract'||typeof source.text!=='string'||excluded.test([source.title,source.types].join(' ')))return null;
 if(!Object.hasOwn(designs,basis?.focus)||!Array.isArray(basis.methods)||!Array.isArray(basis.populations))return null;
 const usable=abstractSentences(source).filter(q=>actualMeasurement(q)&&!excluded.test(q)&&!unsupported.test(q));
 const fields=evidenceFields(source,{fields:[]},basis.focus).filter(f=>usable.includes(f.quote));
 const cohort=fields.find(f=>f.field==='研究人群'&&basis.populations.includes(f.mentions[0])&&confirmsGroup(f));
 if(!cohort)return null;
 const field=(field,quote,mentions=[])=>({field,quote,offset:source.text.indexOf(quote),mentions});
 const labels=q=>measurementLabels(q,true).filter(m=>basis.methods.includes(m));
 const method=usable.find(q=>observedMethod.test(q)&&labels(q).length);
 if(!method)return null;
 const methods=labels(method);
 // "External validation is needed" and internal cross-validation are not
 // independent validation. Site-held-out studies need not say "external".
 const design=basis.focus==='external'?usable.find(q=>outside.test(q)):fields.find(f=>f.field==='相近设计线索')?.quote;
 if(!design)return null;
 if(basis.focus==='incremental'&&!/\b(?:outperformed|showed|improved|demonstrated|observed|found|confirmed)\b|优于|改善|提升/i.test(design))return null;
 const outcome=fields.find(f=>f.field==='结果线索');
 const results=usable.filter(q=>q===outcome?.quote||recognizedResult.test(q));
 const result=results.find(q=>labels(q).some(m=>methods.includes(m)))??results[0];
 if(!result)return null;
 const mentions=endpoints.filter(([,re])=>re.test(result)).map(([name])=>name);
 const finding=mentions.length?'结果涉及'+mentions.join('、')+'。':'';
 const comparison=crossDisease.test(result)?'跨疾病鉴别的结果不能替代同病异证验证。':
  basis.focus==='change'?'前后变化不能说明测量结果与独立辨证复评同步。':'目标证候的分组与参照需另行核实。';
 return {
  methods,
  fields:[cohort,field('测量方法',method,methods),field('相近设计线索',design,[designs[basis.focus]]),
   field('结果线索',result,mentions)],
  summary:cohort.mentions[0]+'的研究涉及'+methods.join('、')+'及'+designs[basis.focus]+'。'+finding+comparison+'仅作方法参考，不能据此确认目标证候。'
 };
}
