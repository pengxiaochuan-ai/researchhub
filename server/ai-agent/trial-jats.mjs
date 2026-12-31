import {coreDependencyRequire} from '../research-runtime/dependencies.mjs';
import {invalid} from './research-index-http.mjs';

const nodes=(tree,tag)=>tree.filter(node=>Array.isArray(node[tag]));
const one=(tree,tag)=>{
 const matches=nodes(tree,tag);
 if(matches.length!==1)invalid('RESEARCH_INDEX_JATS');
 return matches[0][tag];
};
const attr=(node,name)=>node[':@']?.['@_'+name];
const normalize=value=>value.replace(/\s+/gu,' ').trim();
const skipped=new Set(['table-wrap','table','fig','ref-list','supplementary-material','boxed-text','script','style','fn','disp-formula','graphic']);
function flatten(tree,depth=0){
 if(depth>32)invalid('RESEARCH_INDEX_JATS');
 return tree.map(node=>{
  if('#text' in node)return node['#text'];
  const tag=Object.keys(node).find(k=>Array.isArray(node[k]));
  if(!tag||skipped.has(tag))return '\n';
  const value=flatten(node[tag],depth+1);
  return ['list-item','p','break'].includes(tag)?'\n'+value+'\n':value;
 }).join('');
}

function readBody(xml,{pmid,pmcid,manuscript=false}){
 if(typeof xml!=='string'||xml.length>2097152||/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(xml)||
   (xml.match(/</g)||[]).length>100000)invalid('RESEARCH_INDEX_JATS');
 const source=xml.replace(/<!DOCTYPE[^>]*>/gi,'');
 const {XMLParser,XMLValidator}=coreDependencyRequire()('fast-xml-parser');
 if(XMLValidator.validate(source)!==true)invalid('RESEARCH_INDEX_JATS');
 const tree=new XMLParser({preserveOrder:true,ignoreAttributes:false,parseTagValue:false,
  trimValues:false,htmlEntities:true,processEntities:true}).parse(source);
 const root=manuscript?one(tree,'pmc-articleset'):tree;
 const article=one(root,'article');
 const type=attr(nodes(root,'article')[0],'article-type');
 if(type&&!['research-article','brief-report','article'].includes(type))invalid('RESEARCH_INDEX_JATS');
 const meta=one(one(article,'front'),'article-meta');
 const ids=name=>nodes(meta,'article-id').filter(n=>attr(n,'pub-id-type')===name)
  .map(n=>normalize(flatten(n['article-id'])));
 const primary=ids('pmid'),archive=[...ids('pmcid'),...ids('pmc').map(v=>'PMC'+v.replace(/^PMC/,''))];
 if(!/^[1-9]\d{0,10}$/.test(pmid)||!/^PMC[1-9]\d{0,10}$/.test(pmcid)||
  primary.length!==1||primary[0]!==String(pmid)||archive.length!==1||archive[0]!==pmcid)invalid('RESEARCH_INDEX_ID');
 if(manuscript){
  if(!nodes(article,'body').length&&!nodes(meta,'abstract').length)invalid('RESEARCH_INDEX_JATS');
  if(!nodes(article,'body').length||!ids('manuscript-id').some(id=>/^[A-Z]+[0-9]+$/.test(id)))return null;
 }
 return one(article,'body');
}

// Only direct body sections and paragraphs supply evidence. Discussion is allowed
// for the authors' own stated limitations, never for extracting another trial's arms.
function collect(body){
 const rows=[];
 function visit(section,path=[],inherited='',role='',depth=0){
  if(depth>16)invalid('RESEARCH_INDEX_JATS');
  const title=normalize(flatten(nodes(section,'title')[0]?.title??[])).slice(0,110);
  const scope=title+' '+role;
  const current=title||role?[...path,title||role]:path;
  if(/references|bibliography|supplement|acknowledg|introduction|literature review|related work|prior studies/i.test(scope))return;
  let area=inherited;
  if(/limitations?\b/i.test(scope))area='limitations';
  else if(/discussion|conclusion/i.test(scope))area='discussion';
  else if(!area&&/methods?|methodology|trial design|participants?|patients?|interventions?|outcome measures?|randomi[sz]ation/i.test(scope))area='methods';
  else if(!area&&/results?|findings|participant flow/i.test(scope))area='results';
  let index=0;
  for(const item of section){
   if(item.sec){visit(item.sec,current,area,attr(item,'sec-type')??'',depth+1);continue;}
   if(!item.p)continue;
   index++;
   if(!area)continue;
   let limits=area==='limitations';
   for(const text of flatten(item.p).split(/\n/)){
    const paragraph=normalize(text);
    if(!paragraph||paragraph.length>30000)continue;
    for(const sentence of paragraph.split(/(?<!\b(?:Fig|Dr|Mr|al|e\.g|i\.e)\.)(?<=[.!?]|[.!?]\d{1,3}(?:,\d{1,3}){0,4}|[.!?][”’])\s+(?=[A-Z0-9“])/u)){
     // Keep only whole criteria at a list separator. Never cut off a negation
     // or truncate a sentence about allocation, a measurement or missingness.
     let quote=sentence;
     if(quote.length>400&&/inclusion criteria|eligible for inclusion|eligibility criteria/i.test(quote)){
      const endpoints=[...quote.slice(0,400).matchAll(/[,;] (?=\(\d+\))/g)];
      if(endpoints.length)quote=quote.slice(0,endpoints.at(-1).index);
     }
     if(area==='discussion'&&/\b(?:our study|this study|study|our trial) (?:has |had |have |is subject to )?(?:several |some |a few )?limitations?\b|^Several limitations|^There are (?:some |several )?limitations? to (?:our|this)/i.test(quote))limits=true;
     if(area==='discussion'&&!limits||quote.length<14||quote.length>400||
       /\b(?:previous|earlier|other|prior|another) (?:study|studies|trials?|research)|et al\./i.test(quote))continue;
     const location=current.join(' › ')+' · 第 '+index+' 段';
     rows.push({quote,location,title,area:limits?'limitations':area});
    }
   }
  }
 }
 visit(body);
 if(!rows.length)invalid('RESEARCH_INDEX_JATS');
 return rows;
}

const evidence=row=>({quote:row?.quote??'',location:row?.location??''});
function first(pool,...patterns){
 for(const pattern of patterns){
  const match=pool.find(row=>pattern instanceof RegExp?pattern.test(row.quote):pattern(row));
  if(match)return match;
 }
}
const assignment=/\b(?:assigned|allocated|randomi[sz]ed)\b.{0,55}\b(?:to|into)\b.{1,120}\b(?:or|versus|vs\.?|and the .{1,50} group|sham)\b/i;
function fieldsOf(methods,limits){
 const design=methods.filter(r=>!/(statistic|sample size|power calculation|data analys)/i.test(r.title));
 const arms=design.filter(r=>!/(?:not|never) (?:randomly )?(?:assigned|allocated|randomized)|healthy (?:control|volunteer|participant)|exclu(?:sion|ded)|sample size|adverse events|previous (?:study|trial)/i.test(r.quote));
 const field=(key,label,row)=>({key,label,...evidence(row)});
 return [
  field('population','研究人群',first(design.filter(r=>!/healthy (?:controls?|participants?|volunteers?)/i.test(r.quote)),/inclusion criteria|eligible for inclusion|eligibility criteria/i,
    /\bdiagnosed (?:by|using|based)|(?:patients?|participants?|adults?) with .{2,100}(?:recruited|enrolled|included)|(?:recruited|included|enrolled).{1,50}(?:patients?|participants?) with/i)),
  field('intervention','干预',first(arms,/\b(?:study|intervention|experimental|treatment|real .{1,30}) group (?:was given|received|underwent|took)\b/i,
    /\b(?:assigned to .{2,60} group received|delivered .{1,90}intervention|combination (?:therapy )?group (?:received|consisted))\b/i,
    assignment,/\b(?:selected|used) .{1,60} (?:in|for) the .{1,20} group were\b/i)),
  field('comparator','对照',first(arms,/\b(?:control|placebo|sham .{1,30}|comparison|monotherapy) group (?:was given|received|underwent|took|consisted)\b/i,
    r=>/control group/i.test(r.title)&&/usual care|usual medical care|treatment|received|instructed|encouraged|allowed/i.test(r.quote),
    assignment,/\b(?:placebo|sham|control) group\b.{0,90}\b(?:given|received|treated|provided)\b/i)),
  field('outcomes','结局指标',first(design,/(?:co)?primary (?:end ?points?|outcomes?)(?: measures?| measurements?)?(?: employed)? (?:was|were|is|are|included|comprised)\b/i,
    /\b(?:co)?primary (?:outcome|end ?point)/i,r=>/observation indicators|measures|outcomes/i.test(r.title)&&/(?:assess|measur|index|scale|scor)/i.test(r.quote))),
  field('limitations','作者报告的局限',first(limits,/limitations? (?:include|was|is)|small sample|sample size .{1,40}small|(?:power|bias) of (?:our|the) study|unable to recruit/i,
    r=>/^(?:first|second|one limitation)|\b(?:may limit|limited by|could introduce bias)/i.test(r.quote)))
 ];
}

// These are evidence signals, not RoB 2 judgements. A protective measure never
// discharges the need to check the target outcome, time point and estimand.
const negated=/(?:\b(?:no|not|never|unable|unblinded|without|lack|failed|impossible|unmasked|inadequate|unconcealed|didn['’]t|wasn['’]t|weren['’]t)\b|non[- ]blind)/i;
function domain(key,label,followUp,...rules){
 for(const [row,assessment,reason] of rules)if(row){
  return {key,label,...evidence(row),assessment,reason:reason||followUp};
 }
 return {key,label,...evidence(),assessment:'依据不足',reason:followUp};
}
function domainsOf(methods,results,limits){
 const trial=methods.filter(r=>!/(sample size|power calculation)/i.test(r.title));
 const safeguards=trial.filter(r=>!negated.test(r.quote.replace(/\bnot involved in\b/ig,'')));
 const caution=[...trial,...limits];
 const unmasked=first(caution,r=>/\bopen[- ]label\b/i.test(r.quote)&&!/(?:not|no) (?:an? )?open[- ]label/i.test(r.quote),/\b(?:patients?|participants?|personnel|therapists?|acupuncturists?|investigators?)\b.{0,70}(?:not |un)(?:be )?(?:blind|mask)|(?:unable to|did not|could not) (?:blind|mask) (?:participants|patients|personnel)|challenging to achieve .{0,16}blinding/i);
 const absent=first(results.filter(r=>!/\b(?:but|however|except|whereas|although|intervention group|control group|in the .{1,30} arm)\b/i.test(r.quote)),/\bno (?:patients?|participants?|individuals?|subjects?) (?:were |was )?lost to follow[- ]?up|\bno (?:withdrawals?|losses|drop[- ]?outs?) (?:were|occurred)|\bnone .{1,30} lost to follow/i);
 const missing=first(results.filter(r=>r!==absent&&!/before (?:randomi[sz]ation|enrollment|recruitment)|\b(?:no|zero|without) (?:drop[- ]?outs?|losses|withdrawals?)|\b0 (?:patients|participants) were lost/i.test(r.quote)),
   /attrition from follow.up|requested (?:complete )?study withdrawal/i,
   /did not (?:complete|participate in|attend|return for) .{0,55}(?:treatment|post-treatment|assessment|follow-up|visit|scan|questionnaire)/i,
   /\bwithdrawn\b|\bwithdrew\b|\blost to follow[- ]?up|\bloss (?:from|to) (?:the )?follow|\bdropped out|\bmissing (?:data|outcome)/i,
   /\bexcluded from (?:the )?(?:final |further )?analys/i);
 const missingMethods=first(trial,/sensitivity analys.{0,100}imputation|imput.{0,100}missing|missing.{0,100}imput/i);
 return [
  domain('randomization','随机过程','核对序列生成、分配隐藏和基线平衡。',
   [first(trial,/(?:not|never) (?:adequately )?(?:randomized|randomised|concealed)|(?:no|without) (?:allocation )?concealment|alternat(?:ely|ing) assigned|unconcealed/i),'需关注','核实研究人员能否预见或改变分配。'],
   [first(safeguards,/opaque envelopes?|sealed envelopes?|allocation concealment|concealed allocation|concealed until/i,
    /randomi[sz]ation sequence.{0,45}computer.generated|random (?:allocation )?(?:sequence|numbers?)|randomi[sz]ed numbers|block randomi[sz]ation|computerized randomi[sz]ation/i),'已报告措施'],
   [first(trial,/randomly (?:assigned|allocated)|randomi[sz]ed.{0,28}trial/i),'依据不足','仅有随机分组线索，仍需核实序列和分配隐藏。']),
  domain('deviations','偏离预定干预','核对两组执行情况、共同干预和按原分组分析情况。',
   [first(limits,/low (?:adherence|rates of .{0,20}attendance)|poor (?:adherence|compliance)/i),'需关注','核对依从性差异是否与试验情境或分组有关。'],
   [unmasked,'需关注','知晓分组可能影响干预执行，需核对实际偏离及分析人群。'],
   [first(safeguards,/intention.to.treat|(?:participants?|patients?).{0,35}were blinded/i),'已报告措施'],
   [first(results,/\b(?:adherence|compliance|attendance) rate|median number of .{1,45}sessions attended/i),'需核对']),
  domain('missing','缺失结局','分组核对目标结局的可用人数、缺失原因和敏感性分析。',
   [first(limits,/disproportionate.{0,40}missing|differential attrition|more missing data|unequal (?:losses|attrition)/i),'需关注',
    missingMethods?'分组缺失可能不均，需核对插补假设及敏感性分析。':'核对分组缺失差异及其与结局的关联。'],
   [missing,'需关注','核对退出或排除发生的时点及其影响的结局，不将其一律视为失访。'],
   [absent,'明确无失访','文中明确报告未失访，仍需核对各时点是否完成测量。'],
   [missingMethods,'已报告措施','核实缺失假设、实际缺失人数及敏感性分析。']),
  domain('measurement','结局测量','核对测量工具、评估者是否知晓分组以及两组测量的一致性。',
   [first(caution,/(?:no (?:assessor )?blinding|unblinded (?:outcome )?assessors?)|(?:assessors?|evaluators?|raters?).{0,35}(?:not |un)(?:be )?(?:blind|mask)|unable to (?:blind|mask).{0,60}(?:assessors?|participants?)|patient.reported outcome measures/i),'需关注','核对评估者或自报者知晓分组是否影响测量。'],
   [first(safeguards,/(?:assessors?|evaluators?|raters?).{0,120}(?:blind|mask)|(?:blind|mask).{0,40}(?:assessors?|evaluators?|raters?)/i),'已报告措施','核对盲法覆盖的具体结局，评估者盲法不保证受试者自报不受影响。'],
   [first(trial,/self.report|patients? to report|participants? to report|self.rating/i),'需核对','自报结局需核实受试者是否知道分组。'],
   [first(trial,/visual analog(?:ue)? scales?|questionnaire.{0,50}(?:completed|administered)/i),'需核对','核对量表的填写人及其对分组的知情情况。']),
  domain('reporting','选择性报告','按注册和预先分析计划核对结局、时点及备选分析。',
   [first(caution,/(?:not |no |lack of |without )(?:having )?(?:prospectively? )?(?:pre-?)?regist|retrospectively registered|registered retrospectively/i),'需关注','核对注册时间和预先分析计划，不能据此断定存在选择性报告。'],
   [first(safeguards,/post[- ]hoc (?:exploratory )?analys/i),'需关注','分开解释事后探索与预设的目标分析。'],
   [first(safeguards,/\b(?:NCT\d{7,9}|ChiCTR[-\w]+)|(?:study|trial|experiment).{0,220}registered (?:with|at|on|in)\b|pre.specified analysis/i),'需核对','注册线索不能证明按计划报告，需比对原始登记和分析计划。'])
 ];
}

export function extractJats(xml,ids){
 const body=readBody(xml,ids);
 if(!body)return null;
 const rows=collect(body);
 const methods=rows.filter(r=>r.area==='methods');
 const results=rows.filter(r=>r.area==='results');
 const limits=rows.filter(r=>r.area==='limitations');
 if(!methods.length&&!results.length)invalid('RESEARCH_INDEX_JATS');
 return {fields:fieldsOf(methods,limits),domains:domainsOf(methods,results,limits)};
}
