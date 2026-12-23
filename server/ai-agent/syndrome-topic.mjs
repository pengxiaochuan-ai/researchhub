// Search vocabulary only. Never infer a diagnosis, disease or the study country from a term.
const patterns=['liver qi stagnation','liver-qi stagnation','stagnation of liver qi'];
const measures=['biomarker','biomarkers','metabolomics','metabolomic','proteomics','brain imaging','fNIRS','EEG','tongue','voice','diagnostic model','neuroimaging'];
export const syndromeFocus='syndrome-measures';
const syndrome='肝郁气滞证';
export const isSyndromeTopic=text=>text.includes(syndrome)&&!!text.match(objective);
const objective=/客观化|客观指标|客观辨识|客观诊断|客观标志物|生物标志物|可量化(?:的|\s+)?辨证指标/gu;

export function syndromeTopic(words,dictionary){
 if(!isSyndromeTopic(words))return null;
 // Parse complete phrases only. Any unsupported restriction stays in the residue.
 const residue=words.replace(syndrome,' ').replace(objective,' ').replace(/国内外|国内\s+国外|(?:发展|进行)?到(?:什么|何种)程度了?|发展水平|(?:进行|发展)?到哪一步了?|如何|(?:发展得?)?怎么样了?|怎样了?|够吗|充分吗/gu,' ');
 const depression=residue.includes('抑郁症');
 if(residue.replace('抑郁症','').trim())return null;
 const groups=[
  {zh:syndrome,en:patterns,cn:[]},
  {zh:'客观化',en:measures,cn:['生物标志物','生物标记物','代谢组学','蛋白质组学','脑成像','脑电','舌象','语音','诊断模型','神经影像','客观指标','客观辨识']},
 ];
 if(depression){
  const term=dictionary.terms.find(t=>t.zh==='抑郁症'&&t.enabled);
  if(!term)return null;
  groups.push({zh:term.zh,en:term.en,cn:[]});
 }
 if(groups.some(g=>dictionary.terms.some(t=>t.zh===g.zh&&!t.enabled)))return null;
 const conceptGroups=groups.map(g=>({id:'agent:'+g.zh,zh:g.zh,relationship:'retrieval_variant',terms:[g.zh,...g.cn,...g.en]}));
 return {topic:(depression?'抑郁症':'')+syndrome+'客观化',evidenceFocus:syndromeFocus,
  terms:groups.map(g=>[...g.en]),local:{mode:'mapped',dictionaryVersion:dictionary.version,conceptGroups,
   appliedTerms:conceptGroups.flatMap(g=>g.terms),warning:'客观化按测量方法检索，诊断标准与研究对象需逐篇核对。'}};
}
