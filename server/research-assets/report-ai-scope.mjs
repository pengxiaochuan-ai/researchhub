import {pairedVersions} from '../../src/paired-analysis.js';
import {isRawPlan,rawMetrics,rawVersions} from '../../src/raw-technical-analysis.js';
import {assertT17Presentation} from '../research-analysis/t17-report-content.mjs';
import {searchReportFragments} from './report-ai-search.mjs';

const roles=['baseline','followup','change'];
const captions={
 baseline:'基线表仅描述配对受试者的基线观测值。',
 followup:'复查表仅描述配对受试者的复查观测值。',
 change:'配对变化表先按受试者逐人计算复查减基线，再汇总差值。',
 technical:'仅描述基线原件的技术采集指标。统计单位为受试者，采样点、像素或帧均不代表人数，不能据此判断个体健康状态。'
};
export const reportScopeCaption=role=>captions[role];

// Only the same-transaction native T17 reconstruction supplies this information.
// No arbitrary variable names, identifiers or actual measurements enter the binding.
export function reportProfile({basis,version}){
 const presentation=version?.contentBlocks?.[0]?.presentation;
 const matches=versions=>basis?.sapVersion===versions.sapVersion&&basis?.variableMapVersion===versions.variableMapVersion;
 const typed=[pairedVersions,rawVersions].some(v=>basis?.sapVersion===v.sapVersion||basis?.variableMapVersion===v.variableMapVersion);
 if(!typed&&!isRawPlan(presentation))return null;
 const unsupported={kind:'unsupported'};
 if(!presentation)return unsupported;
 try{assertT17Presentation(presentation);}catch{return unsupported;}
 const {variables}=presentation;
 if(isRawPlan(presentation))return matches(rawVersions)?{kind:'technical',metric:variables[0].key}:unsupported;
 if(!matches(pairedVersions)||variables.length%3)return unsupported;
 for(const [i,v]of variables.entries()){
  const first=variables[i-i%3];
  if(!first.key.endsWith('_baseline')||v.key!==first.key.slice(0,-'baseline'.length)+roles[i%3]||
     v.formVersionId!==first.formVersionId||v.fieldKey!==first.fieldKey)return unsupported;
 }
 return {kind:'paired',tableCount:variables.length};
}

const normalize=text=>text.normalize('NFKC').replace(/\s+/gu,'');
const roleWords=/复查(?:值)?(?:减去?|[-−])基线(?:值)?|配对变化(?:值|量)?|(?:配对)?差值|变化值|基线|复查/gu;
const roleOf=word=>word==='基线'?'baseline':word==='复查'?'followup':'change';
const intro=/^(?:请问,?)?(?:请)?(?:帮我)?(?:解读|解释|说明|概括|总结|如何理解|怎么理解)?(?:一下)?(?:这份报告|本报告|报告|这里)?(?:中的|的|中)?/u;
const citation=/(?:并|并请|请)?(?:引用|附上|给出|提供|标注)(?:对应|报告)?(?:原文|原文出处|出处|原文位置)[。?]?$/u;
const pairedMetric=text=>text.replaceAll('平均值','均值').replace(/(?<!样本)标准差/gu,'样本标准差');
const suffix=/并说明|的含义|的意义|是什么意思|代表什么|表示什么|意味着什么|有什么含义|有什么意义|是什么|如何理解|怎么理解|以及|分别|的|和|与|及|、|,|。|\?/gu;
const scopeQuery=/(?:基线|复查|变化|差值|总数|有记录数|缺失数|最小值|最大值|均值|平均值|中位数|标准差)/u;
const isMain=p=>!['可复核附录','可复核来源'].includes(p.headingPath[0]);
const asQuery=(selected,query)=>({...selected,query});

// Match the full request against the verified main tables. An appendix, a second
// variable, an unknown condition or a reversed direction cannot fill a gap.
export function scopedReportEvidence(question,parts,profile,metrics,{free=false}={}){
 if(!profile||profile.kind==='unsupported')return null;
 if(free&&!scopeQuery.test(question))return null;
 const main=parts.filter(isMain),tables=main.filter(p=>p.kind==='table');
 // Use the ordinary query validator and evidence bounds even for misses.
 const miss=searchReportFragments(question,parts.slice(0,1),{seedAsset:true});
 const empty=()=>({...miss,status:'no_evidence',evidence:[]});
 const typed=profile.kind==='paired';
 if(tables.length!==(typed?profile.tableCount:1))return empty();
 let rest=normalize(question).replace(intro,'').replace(citation,'');
 const overview=/^(?:请)?(?:解读|解释|概括|说明|总结)?(?:这份报告|本报告)[。?]?$/u.test(normalize(question));
 if(typed&&!scopeQuery.test(rest)&&!overview){
  if(!/^(?:分析范围|使用限制)[。?]?$/u.test(rest))return empty();
  return asQuery(searchReportFragments(rest,main.filter(p=>p.kind==='paragraph'),{seedAsset:true}),question);
 }
 let role='technical',candidates=tables;
 if(typed){
  // Only discard a fixed, non-numeric description of the pairing unit.
  // Unknown eligibility conditions, other time points and negation must remain.
  rest=rest.replace(/^同一(?:名|位|个)?(?:受试者|被试者?)(?:的)?/u,'');
  const found=new Set([...rest.matchAll(roleWords)].map(([word])=>roleOf(word)));
  if(found.size!==1){
   // Free search may show every named table, but never pick one to interpret.
   const term=pairedMetric(rest).replace(/[。?,]+$/u,'');
   if(free&&found.size===0&&metrics.includes(term))return asQuery(searchReportFragments(term,tables,{seedAsset:true}),question);
   return empty();
  }
  [role]=found;
  candidates=tables.filter((_,i)=>roles[i%3]===role);
  // A short label can be part of another label, e.g. 观察值 / 可选观察值.
  // Remove only a contained match. Separate mentions and duplicate labels
  // must remain ambiguous, even if one happens to be longer.
  const unique=(labels)=>{
   const hits=labels.filter(label=>label&&rest.includes(label));
   const top=hits.filter(label=>!hits.some(other=>other!==label&&other.includes(label)));
   if(top.length!==1)return null;
   const remaining=rest.replace(top[0],'');
   return hits.some(label=>remaining.includes(label))?null:top[0];
  };
  const titles=candidates.map(p=>normalize(p.headingPath[0]));
  const title=unique(titles);
  if(title){
   candidates=[candidates[titles.indexOf(title)]];
   rest=rest.replace(title,'');
  }else{
   rest=rest.replace(roleWords,'').replace(/[()]/gu,'');
   const names=candidates.map(p=>normalize(p.headingPath[0].split(' · ').slice(0,-1).join(' · ')));
   const name=unique(names);
   if(name){
    candidates=[candidates[names.indexOf(name)]];
    rest=rest.replace(name,'');
   }
  }
 }else{
  const metric=rawMetrics.find(m=>m.variable.key===profile.metric);
  if(!metric)return empty();
  rest=rest.replace(normalize(metric.label),'').replace('技术采集指标','').replace('采集指标','');
 }
 if(candidates.length!==1)return empty();
 rest=typed?pairedMetric(rest):rest.replaceAll('平均值','均值');
 const requested=metrics.filter(term=>rest.includes(term));
 for(const term of requested)rest=rest.replaceAll(term,'');
 const limits=rest.includes('使用限制');
 rest=rest.replace('使用限制','').replace(suffix,'');
 const [table]=candidates;
 // Free retrieval can show the whole named table. For a paid paired
 // interpretation, require at least one explicit, verifiable statistic.
 if(rest||typed&&!free&&!requested.length||requested.some(metric=>!table.text.includes('| '+metric+' |')))return empty();
 const evidence=[table];
 if(limits||overview){
  const restriction=main.find(p=>p.text.startsWith('> 通用合成研究数据，仅用于科研流程软件验证。'));
  if(!restriction)return empty();
  evidence.push(restriction);
 }
 const result=searchReportFragments('本报告',evidence,{seedAsset:true});
 return {...result,query:question,plan:{...result.plan,reportRole:role,requested}};
}
