// Evidence v1. Locations are UTF-16 offsets in the signed abstract. The title
// can refine the population but cannot establish treatment assignment.
const populations=[
 [/post[- ]ischemic stroke insomnia/i,'缺血性卒中后失眠'],
 [/post[- ]stroke insomnia/i,'卒中后失眠'],
 [/chronic insomnia disorder of heart[- ]kidney disharmony/i,'心肾不交型慢性失眠'],
 [/elderly patients with insomnia|insomnia in the elderly/i,'老年失眠'],
 [/intractable insomnia/i,'难治性失眠'],
 [/primary insomnia/i,'原发性失眠'],
 [/chronic insomnia/i,'慢性失眠'],
 [/\binsomnia\b/i,'失眠']
];
const outcomes=[
 [/\bISI\b|insomnia severity index/i,'失眠严重程度（ISI）'],
 [/\bPSQI\b|pittsburgh sleep quality index/i,'睡眠质量（PSQI）'],
 [/\bPSG\b|polysomnography/i,'多导睡眠监测（PSG）'],
 [/sleep structure index/i,'睡眠结构'],[/total sleep time/i,'总睡眠时间'],[/wake after sleep onset/i,'入睡后清醒时间'],[/total sleep duration/i,'总睡眠时间'],
 [/sleep latency/i,'入睡潜伏期'],[/sleep efficiency/i,'睡眠效率'],[/actigraphy/i,'体动记录'],
 [/clinical remission/i,'临床缓解'],[/clinically important difference/i,'最小临床重要差异'],
 [/hypnotic medication use/i,'催眠药使用'],[/\bSRSS\b/,'睡眠自评（SRSS）'],
 [/clinical (?:efficacy|effect) and safety|clinical efficacy was assessed/i,'临床疗效'],
 [/functional connectivity.*hypothalamus/i,'下丘脑功能连接'],[/rsFC values within EN/i,'情绪网络功能连接'],
 [/\bfMRI data\b/i,'功能磁共振指标'],[/\bNIHSS\b/,'卒中严重程度（NIHSS）'],
 [/\bHAMD-17\b/,'抑郁（HAMD-17）'],[/\bHAMD\b(?!-17)/,'抑郁（HAMD）'],
 [/\bHAMA\b/,'焦虑（HAMA）'],[/\bSDS\b/,'抑郁（SDS）'],[/\bSAS\b/,'焦虑（SAS）'],
 [/fatigue (?:severity )?scale/i,'疲劳'],[/hyperarousal scale/i,'高唤醒（HAS）'],
 [/Stroop/i,'Stroop 执行功能测验'],[/Wechsler memory/i,'韦氏记忆量表'],
 [/TCM.{0,10}symptom/i,'中医症状'],[/meridian imbalance/i,'经络不平衡值'],
 [/5-HT and DA/i,'血清 5-HT 与多巴胺'],[/brain-related peptide markers.*substance P.*neuropeptide Y.*5-HT1A.*5-HT2A/i,'血清 SP、NPY、5-HT1A 和 5-HT2A'],
 [/\bMoCA\b/i,'认知（MoCA）'],[/\bMMSE\b/,'认知（MMSE）'],[/\bAVMT\b/,'言语记忆（AVMT）'],
 [/\bDST\b/,'数字广度'],[/\bTMT\b/,'连线测验'],[/\bsafety\b/i,'安全性']
];
const designs={
 courses:'各组均接受针刺，只能比较疗程。需核对各组测量时间是否一致。',
 sham:'需核对假针是否可信、盲法是否成功，以及患者组间的睡眠结局。',
 add:'只能评估加用针刺的增量作用，需核对两组完整用药和依从性。',
 drug:'药物对照可比较治疗方案，难以分离针刺操作与期待效应。',
 strategy:'两组均接受针刺，只能比较选穴策略。',
 multi:'药物和假针是两个独立对照，需分别核对组间差异及多重比较。',
 shallow:'浅刺可能产生刺激，不能假定对照完全无效。'
};
const drugs=[[/\bestazolam\b/i,'艾司唑仑'],[/\blorazepam\b/i,'劳拉西泮'],[/\beszopiclone\b/i,'右佐匹克隆'],[/\balprazolam\b/i,'常规西药（含阿普唑仑）']];
const techniques=[
 [/Tiaoshu Anshen/i,'调枢安神针刺'],[/Tiaowei Jiannao/i,'调卫健脑针刺'],
 [/reducing the south to reinforce the north/i,'泻南补北针刺'],
 [/warm acupuncture of Mongolian medicine/i,'蒙医温针'],[/based on syndrome differentiation/i,'辨证配穴针刺']
];

function arms(method){
 const find=re=>method.find(s=>re.test(s.quote));
 const assigned=find(/\brandom(?:ly|ized|ised)\b/i);
 if(!assigned||find(/\b(?:prior|previous) (?:studies|trials)|not (?:random|given|receive)|did not receive|neither|no acupuncture|without acupuncture/i))return;
 const duration=assigned.quote.match(/receive ((?:\d+,? )+(?:or |and )\d+) weeks of acupuncture/i);
 if(duration)return ['courses',duration[1].match(/\d+/g).join('、')+' 周针刺','不同疗程互比',[assigned],[assigned]];
 const active=find(/(?:observation|study|treatment|acupuncture) group.{0,140}?\bacupuncture\b|acupuncture (?:was |group|treatment)|real (?:and sham )?acupuncture/i);
 if(!active)return;
 const technique=techniques.find(([re])=>find(re));
 const intervention=technique?.[1]??'针刺';
 const refs=technique?[active,find(technique[0])]:[find(/acupuncture group was treated|in the (?:acupuncture|observation) group.*acupuncture/i)??active];
 const shallow=find(/control group.{0,70}shallow needling at non-effective points/i);
 if(shallow)return ['shallow',intervention,'非有效穴位浅刺',refs,[shallow]];
 const routine=find(/control group.{0,60}routine acupuncture/i);
 const selection=find(/observation group.*jing\s*-well.*acupuncture/i);
 if(routine&&selection)return ['strategy','根据井穴检测结果选取原穴与背俞穴针刺','常规针刺',[selection],[routine]];
 const sham=find(/(?:assigned|allocated|randomized).*real (?:acupuncture.*?or |and )sham acupuncture|sham[- ]acupuncture group.*sham acupuncture/i);
 const meds=drugs.flatMap(([re,name])=>{
  const s=method.find(s=>re.test(s.quote)&&/(?:control|medication) group/i.test(s.quote));
  return s?[[name,s]]:[];
 });
 if(meds.length>1)return;
 if(meds.length){
  const [drug,dose]=meds[0];
  const base=find(/(?:on the basis of|based on).*control group.*acupuncture/i);
  if(base&&!sham)return ['add',drug+'＋针刺',drug,[dose,base],[dose,find(/control group received/i)]];
  if(!/medication group/i.test(dose.quote)||find(/combined with (?:acupuncture|medication)|also received/i))return;
  if(sham)return ['multi',intervention,drug+'组、'+(/non-invasive/i.test(sham.quote)?'非侵入性':'')+'假针组',refs,[dose,sham]];
  if(!find(/acupuncture group/i)||find(/sham|placebo/i))return;
  return ['drug',intervention,drug,refs,[dose]];
 }
 if(sham&&/real /i.test(sham.quote)&&!find(/(?:third (?:arm|group)|waiting list|usual care|medication group)/i))return ['sham','真针刺','假针刺',[sham],[sham]];
}

// Only expose a profile for a supported, explicitly assigned comparison.
// A generic RCT tag, a background mention, or results alone are insufficient.
export function trialEvidenceProfile(source){
 const {title,text}=source;
 if(source.coverage!=='abstract'||!/\binsomnia\b/i.test(title)||!/\bacupuncture\b/i.test(title))return;
 const start=/\bMethods?\b[: ]*/i.exec(text);
 if(!start)return;
 const from=start.index+start[0].length;
 const part=text.slice(from).split(/\b(?:Results?|Conclusions?|Findings)\b/i)[0];
 const method=Array.from(part.matchAll(/.+?[.!?](?=\s|$)/gu),m=>({quote:m[0],start:m.index+from}));
 const groups=arms(method);
 if(!groups)return;
 const [kind,active,control,a,c]=groups;
 const passages=[];
 function field(label,items){
  const refs=[];
  for(const s of new Set(items.filter(Boolean))){
   let index=passages.findIndex(p=>p.start===s.start);
   if(index<0)index=passages.push({start:s.start,quote:s.quote})-1;
   if(!refs.includes(index))refs.push(index);
  }
  return {label,refs};
 }
 const patients=method.find(s=>/patients (?:with|were)|\bID patients/i.test(s.quote));
 if(!patients||/patients with (?:cancer|depression|anxiety|pain)\b/i.test(patients.quote))return;
 const hc=method.find(s=>/healthy controls/i.test(s.quote));
 const pop=populations.find(([re])=>re.test(title)||re.test(patients.quote));
 const population=field(pop[1]+'患者'+(hc?'（健康人仅作参照）':''),[{start:-1,quote:title},patients,hc]);
 const intervention=field(active,a), comparator=field(control,c);
 const measured=method.filter(s=>/outcomes?|observed|evaluat|assess|scores?|indexes|measured|compar|data|recorded/i.test(s.quote));
 const metrics=[],evidence=[];
 for(const [re,name] of outcomes){
  const match=measured.find(s=>re.test(s.quote));
  if(!match)continue;
  metrics.push((/primary outcome was/i.test(match.quote)&&!match.quote.includes('secondary')?'主要结局 · ':'')+name);
  evidence.push(match);
 }
 // Results can identify a reported measure, never a primary outcome,
 // treatment assignment, magnitude or direction of benefit.
 const results=/\bResults\b[: ]*([\s\S]*?)(?:\bConclusions?\b|$)/i.exec(text);
 if(results&&metrics.includes('功能磁共振指标')){
  for(const m of results[1].matchAll(/.+?[.!?](?=\s|$)/gu)){
   for(const [re,label] of [[/average cerebral blood flow values/i,'平均脑血流'],[/\bPSQI score/i,'睡眠质量（PSQI）'],[/\bHAMA score/i,'焦虑（HAMA）']]){
    if(!re.test(m[0])||metrics.includes(label))continue;
    metrics.push(label);
    evidence.push({start:results.index+results[0].indexOf(results[1])+m.index,quote:m[0]});
   }
  }
 }
 const measures=field(metrics.join('、')||'摘要中未核实',evidence);
 const caution=/[^.?!]*(?:secondary findings should be interpreted cautiously|provides preliminary evidence)[^.?!]*[.?!]/i.exec(text);
 const author=caution?(/cautiously/i.test(caution[0])?'作者提醒谨慎解读次要结果。':'作者将证据标为初步。'):'';
 const checks=[];
 if(metrics.some(m=>m.includes('功能连接')))checks.push('影像与临床结局应分开解读。');
 if(/dropped (?:out|off)|was excluded|was eliminated/i.test(patients.quote))checks.push('需核对脱落或剔除后的分析人群。');
 if(/elderly/i.test(patients.quote))checks.push('老年人群的结果不宜直接外推。');
 const limitations=field(author+'设计解读 · '+designs[kind]+checks.join(''),
  [patients,...a,...c,caution&&{start:caution.index,quote:caution[0]}]);
 return {kind,population,intervention,comparator,outcomes:measures,limitations,passages};
}

export function trialSynthesis(view){
 const rows=view.rows.filter(r=>r.profile);
 const cite=group=>'〔'+group.map(r=>r.id).join('、')+'〕';
 const lines=['### '+view.topic+' · '+(view.controlDesign?'研究不足与对照设计':'试验比较'),
  '本次聚焦随机对照试验'+(view.date?'，发表范围 '+view.date.start+' 至 '+view.date.end:'')+'。'+
  '在 '+view.rows.length+' 篇候选中核实了 '+rows.length+' 篇的分组。仅依据本批摘要，不能据此判断疗效或完成偏倚评级。'];
 if(!rows.length)return [...lines,'未核实可比的干预和对照组，请先查看下方原文。'].join('\n\n');
 lines.push('**现有研究有哪些不足？**');
 if(new Set(rows.map(r=>r.profile.kind)).size>1)lines.push('这批研究的对照组不同，回答的问题也不同，不能把所有结果合成同一个针刺效应。');
 for(const [key,description] of Object.entries(designs)){
  const group=rows.filter(r=>r.profile.kind===key);
  if(group.length)lines.push('- '+description+cite(group));
 }
 const sleep=rows.filter(r=>r.profile.outcomes.label.includes('（PSQI）'));
 if(sleep.length)lines.push('可先比较睡眠质量（PSQI）'+cite(sleep)+'，再按对照类型、人群及测量时间分层。量表相同也不代表可以直接合并。');
 const specific=rows.filter(r=>r.fit.tier==='subgroup');
 if(specific.length)lines.push('特定人群的结果不宜直接推广到所有失眠患者。'+cite(specific));
 const imaging=rows.filter(r=>r.profile.outcomes.label.includes('功能连接'));
 if(imaging.length)lines.push('影像变化不能替代睡眠改善。'+cite(imaging));
 if(view.controlDesign){
  lines.push('**下一步怎样设计对照？**');
  const refs=keys=>{const found=rows.filter(r=>keys.includes(r.profile.kind));return found.length?'可参考'+cite(found):'';};
  lines.push('- 想区分针刺本身的作用，优先考虑真针与可信假针随机比较。两组保持相同的基础照护、接触时间和频次，记录治疗期待并检查受试者盲法。'+refs(['sham','multi']));
  lines.push('- 想知道常规治疗上加用针刺能否带来额外改善，可比较相同常规治疗加针刺与单用常规治疗，记录两组救援用药。'+refs(['add']));
  const isi=rows.filter(r=>r.profile.outcomes.label.includes('（ISI）'));
  lines.push('建议预先确定目标人群、一个主要结局'+(isi.length?'（例如失眠严重程度 ISI'+cite(isi)+'）':'')+'和共同随访时点，采用分配隐藏、独立盲法评估，比较组间变化并报告置信区间。');
 }
 return lines.join('\n\n');
}
