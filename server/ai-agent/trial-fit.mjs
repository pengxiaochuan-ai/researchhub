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

// V2 is deliberately additive. Replay of a signed v1 answer must never
// substitute today's judgement for the original one.
const populations=[
 ['卒中后',/post[ -]?(?:(?:isch[a]?emic|haemorrhagic|hemorrhagic)[ -])?stroke|after (?:an? )?(?:isch[a]?emic )?stroke|stroke (?:patients?|survivors?)|卒中后/i],
 ['药物依赖',/benzodiazepine[ -]dependen|dependen(?:ce|t) (?:on|to) benzodiazepine|药物依赖|苯二氮[䓬卓]类?依赖/i],
 ['合并其他疾病或症状',/complicated (?:with|by)|comorbid|co-morbid|共病|合并症/i],
 ['限定证型',/heart[- ]kidney disharmony|syndrome of|证型|心肾不交/i],
 ['围产期',/post[ -]?partum|perinatal|围产期|产后/i],
];
const extendedPopulations=[
 ...populations,
 ['老年人群',/\belderly\b|\bolder (?:adults|people|patients|individuals)|\bgeriatric|老年/i],
 ['难治性患者',/\b(?:intractable|refractory|treatment[ -]resistant)\b|难治性|顽固性/i],
 ['围绝经或绝经相关人群',/\b(?:climacteric|(?:peri|post)?[ -]?menopaus(?:e|al))\b|更年期|绝经/i],
];
export function screenTrial(source,topic,design,eligible,version=4){
 const fit=assessTrialFit(source,topic,design,eligible);
 if(fit.tier==='indirect')return fit;
 // A prospective pilot may be exploratory too. Require a second signal
 // that this analysis is reusing data from an existing trial.
 if(version>=4&&/exploratory|post[ -]hoc|secondary analys|探索性|二次分析/i.test(source.title||'')&&
    /(?:data|participants|patients|sample) (?:were |was |are |is )?(?:drawn|derived|obtained|selected|extracted) from [^.;]{0,125}(?:trial|RCT)\b|(?:数据|样本|患者)(?:选自|取自|来源于).{0,52}试验/i.test(source.text||''))
  return {tier:'indirect',reason:'基于既有试验的探索性分析，需另核对原试验人群与主要结局'};
 const title=source.title||'';
 const methods=(source.text||'').split(/\b(?:Results|Conclusions?)\b|结果[：:]/i)[0];
 const lines=methods.split(/(?<=[.?!])\s+|[。！？]/u);
 if(source.truncated&&methods===source.text)lines.pop();
 const enrollment=lines.filter(s=>/enrolled|included|recruited|randomi[sz]ed (?:to|into)|纳入|入组/i.test(s)&&
   !/exclu|without|排除|既往研究|previous studies/i.test(s));
 const population=(version===2?populations:extendedPopulations).find(([,re])=>!re.test(topic)&&(re.test(title)||enrollment.some(s=>re.test(s))))?.[0];
 const subgroup=population||fit.tier==='subgroup';
 const allocationLines=lines.filter(s=>/assign|allocat|randomi[sz]ed (?:to|into)|divided into|随机分为/i.test(s));
 // Read only intervention sentences from this abstract. Do not infer that
 // independently mentioned treatments constitute a head-to-head comparison.
 const evidence=lines.filter(s=>!/(?:previous|prior) (?:studies|trials)|既往研究/i.test(s)&&
  /assign|allocat|divided into|randomi[sz]ed (?:to|into)|(?:patients?|group) (?:received|were treated|was treated)|(?:treatment|control|observation|medication) group|随机分为|对照组|治疗组/i.test(s)).join(' ');
 const combination=/combined with|in combination with|adjunctive|add[ -]on|联合|加用/i.test(title)||
  /combined with|in combination with|acupuncture plus|adjunctive|联合|加用/i.test(evidence);
 const mechanism=/functional connectivity|functional magnetic resonance|\bfMRI\b|neural mechanisms?|功能连接|脑机制/i.test(title);
 const cues=[];
 if(subgroup)cues.push(population?'特定人群（'+population+'）':'特定人群');
 if(combination)cues.push('联合干预');
 if(mechanism)cues.push('脑影像或机制研究');
 if(/different acupuncture courses|不同疗程/i.test(title)&&allocationLines.some(s=>/weeks of acupuncture|疗程/i.test(s)))cues.push('比较针刺疗程');
 if(/(?:sham|placebo)[ -](?:electro[ -]?)?acupuncture|假针/i.test(evidence))cues.push('涉及假针');
 if(/(?:treatment|intervention) group,? (?:received |was treated with )?electro[ -]?acupuncture[^.]{0,100}control group/i.test(evidence))cues.push('电针与对照组分别描述');
 if(/noninvasive electroacupuncture/i.test(evidence))cues.push('涉及非侵入性电针');
 if(/medication group|药物组/i.test(evidence))cues.push('设药物组');
 for(const [term,name] of [[/paroxetine/i,'帕罗西汀'],[/fluoxetine/i,'氟西汀'],[/\bSSRIs?\b/i,'SSRI'],[/estazolam/i,'艾司唑仑'],[/benzodiazepine reduction/i,'苯二氮䓬类减量']]){
  if(term.test(evidence)&&!cues.some(c=>c.includes(name)))cues.push('涉及'+name);
 }
 return {tier:subgroup?'subgroup':'matched',reason:cues.join('、')||fit.reason,combination,mechanism};
}
