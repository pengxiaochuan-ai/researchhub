// Search vocabulary only. Never infer a diagnosis, disease or the study country from a term.
const patterns=['liver qi stagnation','liver-qi stagnation','stagnation of liver qi'];
const measures=['biomarker','biomarkers','metabolomics','metabolomic','proteomics','brain imaging','fNIRS','EEG','tongue','voice','diagnostic model','neuroimaging'];
export const syndromeFocus='syndrome-measures';
const syndrome='肝郁气滞证';
const channels=[
 {name:'舌象',pattern:/舌象|舌图|舌像/gu,en:['tongue'],cn:['舌图','舌像']},
 {name:'语音',pattern:/语音|声音特征/gu,en:['voice','speech'],cn:['声音特征']},
 {name:'脑电',pattern:/脑电图?|EEG/giu,en:['EEG','electroencephalography'],cn:['脑电图']},
];
const comparative=/区分|鉴别|辨识|识别|判别|分辨/u;
export const isSyndromeTopic=text=>text.includes(syndrome)&&(!!text.match(objective)||
 comparative.test(text)&&channels.some(c=>text.match(c.pattern)));
const objective=/客观化|客观指标|客观辨识|客观诊断|客观标志物|生物标志物|可量化(?:的|\s+)?辨证指标/gu;

export function syndromeTopic(words,dictionary){
 if(!isSyndromeTopic(words))return null;
 // Parse complete phrases only. Any unsupported restriction stays in the residue.
 const named=channels.filter(c=>words.match(c.pattern));
 let residue=words.replace(syndrome,' ').replace(objective,' ').replace(/国内外|国内\s+国外|(?:发展|进行)?到(?:什么|何种)程度了?|发展水平|(?:进行|发展)?到哪一步了?|如何|(?:发展得?)?怎么样了?|怎样了?|够吗|充分吗/gu,' ');
 if(named.length){
  // Only consume known terms. Unknown comparators, combination requirements,
  // exclusions or additional modalities must remain for clarification.
  for(const c of named)residue=residue.replace(c.pattern,' ');
  residue=residue.replace(/抑郁症\s*患者中?/gu,'抑郁症 ')
   .replace(/(?:帮助|辅助|用于)?(?:区分|鉴别|辨识|识别|判别|分辨)|其他证型|其它证型|同病异证|其他证候|已有|可验证|多模态特征|多模态|特征融合|特征/gu,' ');
 }
 const depression=residue.includes('抑郁症');
 if(residue.replace('抑郁症','').trim())return null;
 const label=named.map(c=>c.name).join('、');
 const groups=[
  {zh:syndrome,en:patterns,cn:[]},
  named.length?{zh:label,en:named.flatMap(c=>c.en),cn:named.flatMap(c=>[c.name,...c.cn])}:{zh:'客观化',en:measures,cn:['生物标志物','生物标记物','代谢组学','蛋白质组学','脑成像','脑电','舌象','语音','诊断模型','神经影像','客观指标','客观辨识']},
 ];
 if(depression){
  const term=dictionary.terms.find(t=>t.zh==='抑郁症'&&t.enabled);
  if(!term)return null;
  groups.push({zh:term.zh,en:term.en,cn:[]});
 }
 if(dictionary.terms.some(t=>!t.enabled&&(groups.some(g=>g.zh===t.zh)||named.some(c=>[c.name,...c.cn].includes(t.zh)))))return null;
 const conceptGroups=groups.map(g=>({id:'agent:'+g.zh,zh:g.zh,relationship:'retrieval_variant',terms:[g.zh,...g.cn,...g.en]}));
 return {topic:(depression?'抑郁症':'')+syndrome+label+'客观化',evidenceFocus:syndromeFocus,
  terms:groups.map(g=>[...g.en]),local:{mode:'mapped',dictionaryVersion:dictionary.version,conceptGroups,
   appliedTerms:conceptGroups.flatMap(g=>g.terms),warning:'客观化按测量方法检索，诊断标准与研究对象需逐篇核对。'}};
}
