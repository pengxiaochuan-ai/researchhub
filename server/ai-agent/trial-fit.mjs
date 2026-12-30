// Keep the v1 screening vocabulary stable for signed-answer replay.
import dictionary from '../hub-sources/search-dictionary-v1.json' with {type:'json'};

const vocabulary=new Map(dictionary.terms.filter(t=>t.enabled).map(t=>[t.zh,t.en]));
const aliases={
 '失眠':['insomnia'],'失眠症':['insomnia'],'抑郁症':['depression','depressive disorder','MDD','depressed patients'],
 '抑郁':['depression','depressive disorder','MDD'],'焦虑':['anxiety'],'焦虑症':['anxiety disorder','anxiety'],
 '针灸':['acupuncture','electroacupuncture','moxibustion','针刺','电针','艾灸'],
 '针刺':['acupuncture','electroacupuncture','电针','needling'],'电针':['electroacupuncture','electro-acupuncture','electro acupuncture']
};
function contains(text,term){
 const normalized=text.toLowerCase().replace(/[-‐–]/g,' ');
 return [term,...(aliases[term]??vocabulary.get(term)??[])].some(t=>{
  const key=t.toLowerCase().replace(/-/g,' ').trim();
  return key&&(/^[a-z ]+$/.test(key)?new RegExp('\\b'+key+'\\b').test(normalized):normalized.includes(key));
 });
}
const secondary=/secondary (?:analysis|analyses)|post[ -]hoc|exploratory analys|ancillary study|subgroup analys|二次分析|事后分析|探索性分析|亚组分析/i;
const special=/post[ -]?(?:stroke|partum)|perinatal|pregnan|adolescen|pediatric|children|parkinson|cancer|comorbid|co[- ]morbid|survivors?|卒中|产后|青少年|合并|共病|肿瘤/i;
const allocation=/assign|allocat|randomi[sz]|divided into|received|treated with|随机分|分配|接受/i;
const stripControl=text=>text.replace(/(?:sham|mock|placebo|simulated|no|without)[ -]+(?:electro[ -]?|manual )?acupuncture|假(?:电针|针刺|针灸)|模拟电针/gi,'');
const treatment=/^(针灸|针刺|电针|艾灸|耳针|头针|毫针|穴位埋线|acupuncture|electroacupuncture|moxibustion)$/i;
export function assessTrialFit(source,topic,design,eligible) {
 const title=source.title||'', body=source.text||'';
 const [first,second]=topic.split('干预');
 const intervention=treatment.test(first)?first:null;
 const condition=second||(!intervention&&first);
 const indirect=reason=>({tier:'indirect',reason});
 if(source.coverage!=='abstract')return indirect('缺少可核对的摘要');
 if(design!=='随机对照研究')return indirect(design+'，未核实为随机对照试验');
 if(/retract|preprint/i.test([title,...(source.types??[])].join(' ')))return indirect('撤稿或预印本，须核对发表状态');
 if(secondary.test(title)||/\b(?:this|a|an|we conducted (?:a|an)) (?:secondary|exploratory|post[ -]hoc) (?:analysis|analyses)/i.test(body))
  return indirect('二次或探索性分析，单独核对主要试验');
 const sentences=body.split(/(?<=[.?!])\s+|[。！？]/u);
 const assignment=sentences.filter(s=>allocation.test(s)&&!/previous (?:studies|trials)|prior studies|既往研究/i.test(s));
 if(intervention&&(!contains(stripControl(title),intervention)&&
   !assignment.some(s=>contains(stripControl(s),intervention))||
   assignment.some(s=>contains(s,intervention))&&!assignment.some(s=>contains(stripControl(s),intervention))))
  return indirect('未确认'+intervention+'是实际干预');
 if(condition){
  if(sentences.some(s=>contains(s,condition)&&/secondary (?:outcome|endpoint|measure)|次要结局|次要终点/i.test(s)&&
   !/primary (?:outcome|endpoint)|主要结局/i.test(s)))
   return indirect('目标症状列为次要结局，需核对主要研究问题');
  const patients=sentences.some(s=>contains(s,condition)&&/patients?|participants?|diagnosed|adults?|subjects?|enrolled|recruited|纳入|患者|诊断/i.test(s)&&!/severity index|rating scale|outcome measures?|症状评分/i.test(s));
  if(!contains(title,condition)&&!patients)return indirect('未核实目标研究人群');
 }
 if(!eligible)return indirect('人群或试验设计未满足直接比较条件');
 if((special.test(title)||sentences.some(s=>special.test(s)&&/enrolled|recruited|eligible|入组|纳入/i.test(s)))&&!(condition&&special.test(condition)))return {tier:'subgroup',reason:'特定人群，需与一般人群分开核对'};
 return {tier:'matched',reason:'人群、干预与试验设计初筛匹配'};
}
