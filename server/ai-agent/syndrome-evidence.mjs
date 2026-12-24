// Fields are pointers to complete abstract sentences, not a model's paraphrase.
// Use distinct labels for a grouping claim, its reference standard and outcomes.
const patient=/\b(?:participants?|patients?|outpatients?|subjects?|enrollees|cohort)\b|患者|受试者|受试人群/i;
const depression=/\b(?:depression|depressive (?:disorder|episode)|MDD)\b|抑郁症|抑郁障碍/i;
const gallstone=/cholelithiasis|gallstones?|胆石症|胆结石/i;
const clinicalMeasure=/\b(?:HAMD|HAM-D|HDRS|Hamilton Depression|PHQ[- ]?9)\b|抑郁量表/i;
const markerTerms=[
 ['抑郁症状评分',clinicalMeasure],
 ['脑网络连接',/connectivity|connectomic|脑连接|脑网络/i],
 ['代谢特征',/metaboli(?:te|c|sm)|metabolomic|代谢/i],
 ['脑区激活',/activation|脑区激活/i],
 ['识别表现',/sensitivity|specificity|accuracy|classification performance|灵敏度|特异度|准确率/i],
 ['重复性',/repeatability|reliability|reproducib|重测|重复性/i]
];
const grouped=/\b(?:subtypes?|subgroups?|syndromes?)\b.{0,40}\b(?:grouped|classified|divided)\b|\b(?:grouped|classified|divided|diagnosed|diagnostic classification)\b.{0,210}\b(?:deficiency|stasis|subtypes?|syndromes?|damp[- ]heat)\b|分为.{0,80}证/i;
const syndrome=/\b(?:TCM|traditional Chinese medicine|syndromes?|liver[ -]qi|Chinese medicine)\b|辨证|证型|中医/i;
const standard=/diagnostic criteria|diagnostic scale|diagnostic guidelines?|according to (?:the )?(?:TCM|traditional Chinese medicine) diagnosis|based on (?:the )?(?:TCM|traditional Chinese medicine) diagnosis|(?:诊断|辨证)(?:依据|量表|标准|指南)/i;
const control=/healthy (?:subjects?|controls?|participants?|volunteers?)|control (?:subjects?|group)|comparator group|compared (?:with|to)|对照组|健康对照|健康参照/i;
const observed=/\b(?:differed|changes? (?:were|was)|differences? (?:were|was)|showed|observed|found|correlated|associated|increased|decreased|higher|lower|overlapped|discriminated|outperformed|resulted in)\b|(?:结果显示|发现|呈正相关|呈负相关|显著升高|显著降低|未见差异|差异无统计学意义)/i;
const planned=/\b(?:hypothes\w+|aims?|aimed|objectives?|purposes?|will|may|might|would|could|should|future|plan\w*|previous|background|expected|sought to)\b|计划|研究目的|预期|此前|拟(?:比较|纳入|研究|观察)/i;
export const actualMeasurement=quote=>!planned.test(quote)&&!/\b(?:background|aiming to|mice|rats?|murine|rodents?|animal models?|intend(?:ed)? to|to investigate whether|hypothesis)\b|小鼠|大鼠|动物实验|拟开展|旨在|目的是/i.test(quote);
const negative=/\b(?:not|never|without|no)\b|没有|未(?:采用|设|收集|使用)/i;
const focuses={
 external:{name:'跨中心外部验证',terms:['external validation','independent cohort','multicenter'],actual:/externally validated|external validation (?:was |has been )?(?:performed|conducted)|validated (?:in|using|on) an independent|在独立(?:样本|中心).{0,18}验证|完成外部验证/i},
 change:{name:'同人纵向变化',terms:['longitudinal','follow-up','pre-post'],actual:/were (?:reassessed|remeasured)|follow[- ]up (?:showed|revealed)|(?:before|baseline|pre[- ]?treatment).{0,190}(?:after|follow[- ]up|post[- ]?treatment)|治疗前后|随访发现/i},
 repeat:{name:'重复测量稳定性',terms:['reproducibility','test-retest','repeatability'],actual:/test[- ]retest reliability (?:was|showed)|repeatability was|重复测量信度为|重测信度为/i},
 incremental:{name:'联合测量的额外增益',terms:['multimodal','incremental value','combined model'],actual:/combined model (?:showed|outperformed|improved)|incremental value (?:was|of)|联合模型.{0,40}(?:优于|改善|提升)/i}
};
const vocabulary={
 '代谢组学':['metabolomics','metabolomic'],'代谢物检测':['metabolites'],'生物标志物':['biomarkers'],'蛋白质组学':['proteomics'],
 '脑电':['EEG','electroencephalography'],'脑成像':['neuroimaging','brain imaging'],'弥散张量成像':['diffusion tensor imaging','DTI'],
 '近红外脑成像':['fNIRS','near infrared spectroscopy'],'语音':['voice'],'舌象':['tongue'],'诊断模型':['diagnostic model']
};
const has=(row,key)=>row.fields.some(f=>f.field===key);
const disease=row=>row.fields?.find(f=>f.field==='研究人群')?.mentions[0];
const evidence=(key,value,source,mentions=[])=>({field:key,quote:value,offset:source.text.indexOf(value),mentions});
export function evidenceFields(source,row,focus){
 const complete=source.text.split(/(?<=[。！？])|(?<=[.!?])\s+/u).map(s=>s.trim())
  .filter(s=>s.length>=12&&s.length<=500&&/[.!?。！？]$/u.test(s)&&!planned.test(s));
 const fields=[];
 const choose=(key,test)=>{
  const value=complete.find(s=>test(s)&&!negative.test(s));
  if(value)fields.push(evidence(key,value,source));
 };
 const group=row.fields.find(f=>f.field==='证候分组'||f.field==='证候与研究对象')?.quote;
 const cohort=[group,...complete].find(t=>t&&patient.test(t)&&!negative.test(t)&&(depression.test(t)||gallstone.test(t)));
 if(cohort)fields.push(evidence('研究人群',cohort,source,[gallstone.test(cohort)?'胆石症相关人群':'抑郁相关人群']));
 choose('证型依据线索',s=>standard.test(s)&&syndrome.test(s));
 choose('比较条件',s=>control.test(s)||grouped.test(s)&&syndrome.test(s));
 // A negative finding is just as important as a positive one. Never infer
 // its clinical meaning, a numeric estimate, or a direction from keywords.
 const outcome=complete.find(s=>observed.test(s)&&!/\b(?:previously|literature|studies have|other studies|it has been)\b|文献报道|既往研究/i.test(s));
 if(outcome)fields.push(evidence('结果线索',outcome,source,markerTerms.filter(([,pattern])=>pattern.test(outcome)).map(([name])=>name)));
 if(focus&&focuses[focus])choose('相近设计线索',s=>focuses[focus].actual.test(s));
 return fields;
}

export function comparisonRequested(text){
 const dimensions=text.match(/研究对象|人群|辨证依据|证型依据|证候依据|对照|结局|分组|测量方法|模态/g)??[];
 return (new Set(dimensions).size>=2||dimensions.length&&/这批|这些|各篇|各项研究|这些研究|逐篇|原文/.test(text))&&
  /比较|对比|并列|逐篇|各篇|分别|整理|提取|列出|差别|核对|对照表/.test(text);
}
export function renderMatrix(rows){
 const list=rows.filter(r=>r.methods?.length);
 if(!list.length)return [];
 return ['**逐篇证据核对**　请在下方展开原文。诊断依据线索不等于已核实完整量表或阈值。',...list.map(r=>{
  const group=has(r,'证候分组')?'有证型分组':has(r,'比较条件')?'见比较条件原句':'对照未核实';
  const basis=has(r,'证型依据线索')?'见诊断依据原句':'证型依据未核实';
  const finding=r.fields.find(f=>f.field==='结果线索');
  const outcome=finding?.mentions?.length?'结果涉及'+finding.mentions.join('、')+'，效应须核对':finding?'有结果原句，须核对结局与效应':'结局未核实';
  return '- 〔'+r.id+'〕'+(disease(r)??'人群待核对')+' · '+basis+' · '+r.methods.join('、')+' · '+group+' · '+outcome+'。';
 }),'测量方法、分组与研究结果分别列出。缺失的条件不由其他研究代填。'];
}

// Match a bounded request only. A new disease or additional restriction must
// not silently be dropped in favour of the previous question.
// Only an explicit request can drop the syndrome constraint for a second,
// methods-only search. Never use free text to build the expanded query.
const methodsClause=/(?:方法查重|比较方法|核对方法|查方法先例|比较研究方法|方法检索)?(?:不限|不限定|不限制|不局限于)(?:同一|相同|该|本)?(?:证候|证型)/u;
export function methodSearchRequested(text){
 const compact=text.normalize('NFKC').replace(/\s/gu,'');
 return methodsClause.test(compact)&&proximityRequest(compact.replace(methodsClause,''));
}
export function methodSearchPlan(plan,basis){
 const focused=nearestPlan(plan,basis);
 if(!focused||focused.terms.length!==3||basis.populations?.length!==1||
    !['抑郁相关人群','胆石症相关人群'].includes(basis.populations[0])||plan.indexes.some(x=>!['pubmed','europepmc'].includes(x)))return null;
 const methods=[...new Set(basis.methods.flatMap(m=>vocabulary[m]))];
 const designs=[...focuses[basis.focus].terms];
 if(basis.focus==='external')designs.push('multi-site');
 return {...plan,terms:[focused.terms[2],methods,designs]};
}
export function proximityRequest(text){
 const input=text.normalize('NFKC').replace(/[\s,.!?、。；;:]/gu,'');
 const match=/近似|相近|相似|接近|类似|查新|同类研究|同类工作|高度重复/.test(input);
 if(!match)return false;
 return !input.replace(/异同|比较|已经|之前|既往|如果|若|假如|评估|评价|审视|能否|如何|查重|相同|题目|想法|帮忙|请|帮我|继续|再|查找|查一下|查一查|检索|搜索|找出|寻找|找|查新|独立|公开|当前|原先|刚刚|上次|现有|前述|调整后|有何|相关性|会|重复性|重新|初步|梳理|必要|进行|能|想|可能|是否可以|考虑|资料|联网|文献|文章|论文|研究|工作|证据|相关|最|高度|已有|加入|一篇|有没有|是否|有无|有哪些|有|吗|过|能否|做|做过|人|其他|别人|与|和|及|按|并|针对|根据|对|比|分析|判断|说明|调整|修改|影响|哪些|需要|如何|什么|改变|保留|推翻|创新性|创新点|创新|新颖性|假设|方向|选题|这个|这些|上述|刚才|上面|上一轮|上轮|这项|该|候选|原来|原|其中|的|还|值得|不同|差异|限制|相似|近似|相近|接近|类似|同类|重复|第一个|首个/gu,'');
}
// Preserve all articles in the comparison. A single proposed verification
// question cannot pool a different condition or borrow a longitudinal cohort
// as if it were a comparison of syndrome subtypes.
export function directionRows(rows,direction){
 const selected=rows.filter(row=>row.methods?.length&&direction?.ids.includes(row.id));
 const grouped=['external','incremental'].includes(direction?.focus)
   ?selected.filter(row=>row.fields?.some(f=>f.field==='证候分组')):[];
 const pool=grouped.length?grouped:selected;
 const known=pool.find(disease);
 return known?pool.filter(row=>disease(row)===disease(known)):pool;
}
export function candidateBasis(view){
 const direction=view?.direction;
 if(!direction||!Array.isArray(direction.ids)||!Object.hasOwn(focuses,direction.focus))return null;
 const linked=directionRows(view.rows,direction);
 const methods=[...new Set(linked.flatMap(row=>row.methods))].slice(0,3);
 if(!methods.length||methods.some(m=>!Object.hasOwn(vocabulary,m)))return null;
 return {focus:direction.focus,ids:linked.map(row=>row.id).sort(),methods,populations:[...new Set(linked.map(disease).filter(Boolean))]};
}
// W identifiers are stable only inside the frozen set. A fresh search must
// re-establish the population and methods instead of reusing those identifiers.
export function continuedDirection(rows,basis,frozen){
 if(!basis?.ids?.length)return null;
 const ids=rows.filter(row=>
  (!frozen||basis.ids.includes(row.id))&&
  row.methods?.some(m=>basis.methods.includes(m))&&
  (!basis.populations.length||basis.populations.includes(disease(row)))
 ).map(row=>row.id);
 const match=candidateBasis({rows,direction:{focus:basis.focus,ids}});
 if(!match||frozen&&match.ids.length!==basis.ids.length)return null;
 // A missing measurement cannot be replaced by a new one or turn a
 // multiple-method proposal into a single-method proposal.
 if(match.methods.length!==basis.methods.length||!basis.methods.every(m=>match.methods.includes(m)))return null;
 return {focus:basis.focus,ids:match.ids};
}
export function nearestPlan(plan,basis){
 const focus=focuses[basis?.focus];
 const names=basis?.methods;
 if(!focus||!Array.isArray(names)||!names.length||!names.every(m=>Object.hasOwn(vocabulary,m)))return null;
 // Compile from a pre-reviewed dictionary, never from a free-text question.
 // Retain the syndrome, selected disease, time, source and design limits.
 const terms=[...new Set([...names.flatMap(m=>vocabulary[m]),...focus.terms])];
 const groups=plan.terms.map((group,index)=>index===1?terms:group);
 const population=basis.populations?.length===1?basis.populations[0]:null;
 // Only narrow an unrestricted parent to the population of the chosen work.
 // Never copy an arbitrary model term or silently replace an existing filter.
 if(groups.length===2&&population==='抑郁相关人群')groups.push(['depression','depressive disorder','MDD']);
 if(groups.length===2&&population==='胆石症相关人群')groups.push(['cholelithiasis','gallstones']);
 return {...plan,terms:groups};
}
const identity=s=>({pmid:String(s.pmid??'').trim(),doi:String(s.doi??'').toLowerCase().trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,''),url:s.url});
export const priorIdentifiers=sources=>sources.map(identity);
export function comparisonIdentifiers(sources,seen=[]){
 const all=priorIdentifiers(sources);
 const records=new Set(all.map(row=>JSON.stringify(row)));
 for(const row of seen){
  const key=JSON.stringify(identity(row));
  if(!records.has(key)){records.add(key);all.push(identity(row));}
 }
 return all;
}
export function knownPaper(paper,prior){
 const {pmid,doi,url}=identity(paper);
 return prior.some(p=>p.pmid&&p.pmid===pmid||p.doi&&p.doi===doi||p.url===url);
}
export function similarities(rows,sources,prior){
 const {basis,identifiers}=prior;
 const papers=rows.filter(row=>row.methods?.length).map(row=>{
  const method=row.methods.filter(m=>basis.methods.includes(m));
  const shared=knownPaper(sources.find(s=>s.id===row.id),identifiers);
  const design=has(row,'相近设计线索');
  const samePopulation=basis.populations.includes(disease(row));
  return {id:row.id,shared,method,design,samePopulation};
 });
 return {focus:basis.focus,goal:focuses[basis.focus].name,methods:basis.methods,papers,...prior.methodSearch&&{methodSearch:true}};
}
export function proximityLevel(similar){
 const matches=similar?.papers?.filter(p=>p.method.length)??[];
 // A paper already in the first set can itself undermine the novelty claim.
 // This does not make it a new cohort or an independent replication.
 return matches.some(p=>p.design&&p.samePopulation)?'close':matches.some(p=>!p.shared)?'near':'none';
}
export function renderSimilar(view){
 const {goal,methods,papers}=view.similar;
 const level=proximityLevel(view.similar);
 const ordered=[...papers].sort((a,b)=>Number(a.shared)-Number(b.shared)||Number(b.design&&b.samePopulation)-Number(a.design&&a.samePopulation)||b.method.length-a.method.length);
 const adjacent=view.rows.filter(r=>r.methodComparison);
 const added=adjacent.filter(r=>!r.methodComparison.shared);
 const note=view.similar.methodSearch?[
  '**同病方法查重（不限证候）**　只比较研究人群、测量方法、验证设计和结局，不作为目标证候的验证证据。',
  ...adjacent.map(r=>'- 〔'+r.id+'〕'+(r.methodComparison.shared?'已读，未计新增':'本次新增题录，独立样本待核')+' · '+r.methodComparison.methods.join('、')+'。'+r.summary),
  ...(!added.length?['未核实新的高度相似方法研究，不能据此主张首创。']:[])
 ]:[];
 const recommendation=level==='close'?'**建议暂缓原创新主张**　有题录同时涉及相近人群、方法与设计。先逐篇核实参照、对照和结局。若问题相同，请放弃重复的主张，转向独立样本复验。':
  adjacent.length?'**建议收窄创新点**　已有研究采用相近方法开展'+goal+'，请放弃仅以“'+adjacent[0].methodComparison.methods.join('、')+'与'+goal+'结合”为首创的表述。保留同病异证比较，按预先固定的独立辨证标准核对结局，确认与这些工作的实质差异后再定题。':
  level==='near'?'**建议收窄方向**　新增题录与原方向有测量方法重合。将人群、对照和评价指标明确到可核实的范围，再核对是否已有同类验证。':
  '**暂不能确认新颖性**　尚未核实其他题录中同样的方法与研究条件。需继续核对全文及其他来源。';
 return ['**相近工作核对**　原方向为'+goal+'，关注'+methods.join('、')+'。按测量方法与验证设计补充检索。',...ordered.map(p=>
  '- 〔'+p.id+'〕'+(p.shared?'上轮已有题录，未计为新增':'本轮另见题录，尚未确认独立样本')+' · '+(p.method.length?'重合方法为'+p.method.join('、'):'未核实方法重合')+' · '+(p.samePopulation?'人群类别相近':'人群可比性待核')+' · '+(p.design?'有相近设计原句':'目标设计待核')+'。'),
  ...note,recommendation,...view.counts.some(r=>r.status!=='complete')?['部分索引未完整读取。未读取的记录不能算作排除证据。']:[],'重复记录按 PMID、DOI 或同一链接识别。本轮只核对可读摘要，没有覆盖所有相近研究。不能据此声称首次或首创。'];
}
