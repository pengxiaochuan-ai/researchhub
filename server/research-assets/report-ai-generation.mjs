import {scopedReportEvidence,reportScopeCaption} from './report-ai-scope.mjs';
import {searchReportFragments} from './report-ai-search.mjs';
import {catalogError} from '../../scripts/research-assets-catalog-contract.mjs';
import {agentQuestionError} from '../../src/agent-question.js';

// This classification comes from the reconstructed, reviewed T17 run. Neither
// the browser, report title nor the asset's editable description is evidence.
export function isSyntheticReport({basis,source}){
 return basis?.purposeKey==='synthetic-research-only'&&source?.skillKey==='descriptive-statistics'
  &&source.status==='completed'&&source.reviewStatus==='confirmed'&&source.environment?.llm===false;
}
export function reportGenerationStatus(binding,generateReport){
 if(typeof generateReport!=='function')return 'not_enabled';
 if(!binding.canUseChat)return 'permission_required';
 return binding.syntheticReport&&binding.reportProfile?.kind!=='unsupported'?'available':'unsupported';
}
const metrics=['总数','有记录数','缺失数','最小值','最大值','均值','中位数','样本标准差','是','否'];
const focusOf=query=>['数据完整性','使用限制','分析范围',...metrics.slice(0,-2)]
 .filter(term=>query.replaceAll('平均值','均值').includes(term));
// T17 appendices repeat the tables with internal paths. Resolve citations
// against the original offsets, omitting appendices only from generation.
export function selectReportEvidence(question,parts,{reportProfile}={}){
 return scopedReportEvidence(question,parts,reportProfile,metrics.slice(0,-2),{free:true})??searchReportFragments(question,parts,{seedAsset:true});
}
export function selectInterpretationEvidence(question,parts,{reportProfile}={}){
 const scoped=scopedReportEvidence(question,parts,reportProfile,metrics.slice(0,-2));
 if(scoped)return scoped;
 const main=parts.filter(p=>!['可复核附录','可复核来源'].includes(p.headingPath[0]));
 const text=question.trim().replace(/^(?:请)?(?:帮我)?(?:解读|解释|说明|概括|总结)/u,'').replace(/^(?:这份报告|本报告)(?:中的|的|中)(?=..)/u,'');
 const query=[...text].length>=2?text:question;
 const result=searchReportFragments(query,main.length?main:parts,{seedAsset:true});
 if(result.status==='ready')return {...result,query:question};
 // A compound request must match all requested metrics within the same table.
 // Never drop an unknown constraint, a clinical endpoint or a negation.
 let rest=text.replaceAll('平均值','均值');
 const tables=main.filter(p=>p.kind==='table'),named=tables.filter(p=>p.headingPath[0]?.length>=2&&rest.includes(p.headingPath[0]));
 for(const table of named)rest=rest.replaceAll(table.headingPath[0],'');
 const requested=focusOf(rest).filter(term=>metrics.includes(term));
 for(const metric of requested)rest=rest.replaceAll(metric,'');
 const limits=rest.includes('使用限制');
 rest=rest.replace(/使用限制|并说明|的含义|是什么意思|以及|分别|如何理解|的|和|与|及|、|，|,|。|？|\?|\s/gu,'');
 if(rest||!requested.length)return {...result,query:question};
 const matches=(named.length?named:tables).filter(t=>requested.every(metric=>t.text.includes('| '+metric+' |')));
 const restriction=main.find(p=>p.text.startsWith('> 通用合成研究数据，仅用于科研流程软件验证。'));
 if(!matches.length||limits&&!restriction)return {...result,query:question};
 return {...searchReportFragments('本报告',limits?[...matches,restriction]:matches,{seedAsset:true}),query:question};
}
const pairedConcepts=new Map([['baseline','配对受试者的基线观测值'],['followup','配对受试者的复查观测值'],['change','受试者配对差值']]);
const system=[
 '你是科研报告解读助手。只根据提供的合成研究描述统计概念，用中文解释读者关心的指标含义、如何对照原表及其使用限制。',
 '材料仅供软件验证，未提供实际数值。不得推测数值大小、比例、趋势、组间差异、疗效或因果，不给出诊断、治疗建议或统计推断。',
 '不得写出任何数字、汉字数词、百分号、公式、网址、引用编号或 Markdown。不可估计的指标仅说明无法据此判断，不猜测原因。',
 '按给定表的范围解释统计概念。禁止调换时点或相减方向，禁止将技术指标解读为健康或疾病状况。只解释列出的关注指标，不推断缺失原因。',
 '仅输出 JSON 对象 {"paragraphs":[{"source":"A","text":"中文解读"}]}。每段只用对应来源提供的信息，source 必须是输入的来源字母，text 只写简洁中文。最多四段。'
].join('\n');

// Only controlled concepts cross the model boundary. Never pass arbitrary
// questions, variable names, units, identifiers, source paths or result values.
export function reportInterpretationPrompt(pack){
 const sources=[],refs=new Map();
 const paired=pairedConcepts.get(pack.plan?.reportRole);
 const required=paired?pack.plan.requested:[];
 if(paired&&(!Array.isArray(required)||!required.length||required.some(term=>!metrics.slice(0,-2).includes(term))))return null;
 for(const part of pack.evidence){
  if(part.headingPath.some(h=>['可复核附录','可复核来源','运行与依据'].includes(h)))continue;
  let facts;
  if(part.kind==='table'){
   const rows=part.text.split('\n').map(line=>line.split('|').map(s=>s.trim()))
    .filter(row=>(paired?required:metrics).includes(row[1])&&(row[2]==='不可估计'||/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(row[2])));
   if(paired&&required.some(name=>rows.filter(row=>row[1]===name).length!==1))return null;
   if(rows.length)facts=rows.map(([,name,result])=>[name,result==='不可估计'?'不可估计':'有汇总结果']);
  }else if(part.kind==='paragraph'){
   if(part.text.startsWith('> 通用合成研究数据，仅用于科研流程软件验证。'))facts=['仅用于科研流程软件验证'];
   else if(part.text.startsWith('统计单位：受试者。仅提供汇总统计，不含个体行数据。'))facts=['统计单位为受试者','只提供汇总结果'];
  }
  if(facts){
   const source=String.fromCharCode(65+sources.length);
   const role=part.kind==='table'?pack.plan?.reportRole:undefined;
   sources.push({source,facts,...(role?{scope:paired??reportScopeCaption(role)}:{})});
   // The paired scope also applies to any paragraph citing use limits.
   refs.set(source,{id:part.id,role:paired?pack.plan.reportRole:role,required:role?required:[],terms:facts.map(f=>Array.isArray(f)?f[0]:f),
    unavailable:facts.filter(f=>Array.isArray(f)&&f[1]==='不可估计').map(f=>f[0])});
  }
 }
 if(!sources.length)return null;
 const focus=pack.plan?.reportRole?[...pack.plan.requested,...(pack.query.includes('使用限制')?['使用限制']:[])]:focusOf(pack.query);
 const prompt=JSON.stringify({task:'解读合成研究固定报告',focus:focus.length?focus:['指标含义与使用限制'],sources});
 // The application, not the model, supplies the verified subtraction order,
 // measured results, fixed quote ranges and use restrictions.
 const instructions=paired?system+'\n逐项使用给定的完整指标名解释其统计含义。只说指标描述什么。勿评价大小、效果或趋势，勿引用其他统计指标或具体时点。相减方向、引用位置和适用限制由系统按原表展示。':system;
 return {system:instructions,prompt,refs};
}
// Clinical claims, observations of magnitude or direction and incompatible
// table roles are never supported by a concept-only prompt. Permit explicit
// limitations, e.g. “不能据此判断疗效”, without masking subsequent assertions.
function unsupportedInterpretation(prose,reference){
 const {role,unavailable=[]}=reference;
 const claims=prose.replace(/(?:无法|不得|不能|不可|不宜|不足以|并非|不代表|不表示|不说明|不反映|不用于|不涉及|不提供|不支持|不构成)(?:据此|由此|直接|单独|进行|得出|判断|推断|说明|评估|用于|确定|反映|解释为|作为|证明|评价|代表)*(?:(?:个体|临床|患者|治疗|统计学|健康|疾病){0,3}(?:效应|效果|疗效|诊断|治疗|健康状态|状况|风险|因果关系|因果|差异|显著性|结论|建议|趋势|判断|推断)(?:、|或|和)?){1,3}/gu,'');
 if(/疗效|有效|无效|治疗|临床|疾病|病情|健康|患病|症状|诊断|证候|抑郁|用药|改善|恶化|异常|正常|因果|显著|上升|下降|升高|降低|变大|变小|较高|较低|偏高|偏低|无变化|没有变化|没有差异|无差异|呈现.+趋势/u.test(claims))return true;
 if(role==='baseline'&&/复查|变化|差值/u.test(prose)||role==='followup'&&/基线|变化|差值/u.test(prose))return true;
 if(pairedConcepts.has(role)){
  // A fixed report may use its canonical phrase, but free-form direction or
  // arithmetic cannot replace the program's description of the paired values.
  const scope=role==='change'?prose.replace(/复查(?:值)?减(?:去)?基线(?:值)?/gu,'配对差值'):prose;
  if(role==='change'&&/基线|复查|随访|初值|终值|前测|后测/u.test(scope))return true;
  if(/减|扣|相加|加上|相除|相乘|倒转|反向|绝对值|总体标准差|标准误/u.test(scope))return true;
  if(/巨大|微小|显然|明显|强烈|可忽略|好转|变差|越[高低大小]|效应量|不变|为正|为负|大于|小于|增大|增加|降低|缩小|差异悬殊|接近于/u.test(claims)
    ||/(?:较|很|更|偏|过|相当|非常|特别|极其|尤其|格外)[大小高低强弱多少]/u.test(claims)
    ||/(?:差异|波动|离散程度|变异|效应|效果|幅度|变化|标准差|均值|中位数|差值)(?:相同|大(?!小)|[小高低强弱])/u.test(claims.replace(/单位与(?:原始)?(?:配对)?差值相同/gu,'同单位')))return true;
  if(unavailable.some(name=>prose.includes(name))&&!/不可估计|无法估计/u.test(prose))return true;
 }
 if(role==='technical'&&/复查|配对|随访|(?:采样点|像素|帧)(?:数)?(?:就是|为|代表|作为|等于)(?:受试者|人数|样本量)/u.test(prose))return true;
 if(unavailable.some(metric=>prose.includes(metric))&&/(?:可以|可据此|可用于|可判断|能够|等于|表示没有|表明没有)/u.test(prose)&&!/(?:不可估计|无法估计)/u.test(prose))return true;
 return false;
}
export function parseReportInterpretation(text,refs){
 if(typeof text!=='string'||text.length>6000)return null;
 let value;try{value=JSON.parse(text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i,'$1'));}catch{return null;}
 if(!value||Object.keys(value).join()!=='paragraphs'||!Array.isArray(value.paragraphs)||!value.paragraphs.length||value.paragraphs.length>4)return null;
 const paragraphs=[],unanswered=new Set([...refs.values()].flatMap(r=>r.required??[]));
 for(const item of value.paragraphs){
  if(!item||Object.keys(item).sort().join()!=='source,text'||!refs.has(item.source)||typeof item.text!=='string')return null;
  const prose=item.text.trim().normalize('NFKC');
  const reference=refs.get(item.source);
  const paired=pairedConcepts.has(reference.role);
  // “同一受试者” denotes the pairing unit, never a result or a count.
  const check=paired?prose.replace(/\s+/gu,'').replace(/同一(?:名|位|个)?(?:受试者|被试者?|人|个体)/gu,'受试者'):prose;
  if(prose.length<6||prose.length>600||!/^([\p{Script=Han} ，。,、；;：（）()“”‘’《》！？:!?])+$/u.test(prose)
   ||/[零〇一二三四五六七八九十百千万亿两壹贰叁肆伍陆柒捌玖拾佰仟半倍]/u.test(check))return null;
  if(unsupportedInterpretation(check,reference))return null;
  // A reference to the centre of dispersion is not an explanation of the mean.
  const described=paired&&check.includes('标准差')?check.replace(/(?:围绕|相对于|偏离|相对)(?:其|样本|差值|各自的)?(?:平均值|均值)/gu,''):check;
  for(const term of focusOf(described)){
   if(metrics.includes(term)&&!reference.terms.includes(term))return null;
   if(reference.required?.includes(term))unanswered.delete(term);
  }
  paragraphs.push({sourceId:reference.id,text:item.text.trim()});
 }
 return unanswered.size?null:paragraphs;
}

export function assertReportQuestion(input){
 if(!input||Object.keys(input).sort().join()!=='question,requestKey'||typeof input.requestKey!=='string'||!/^[A-Za-z0-9_-]{8,128}$/.test(input.requestKey)||agentQuestionError(input.question))
  throw catalogError('INPUT_INVALID',400,'请核对报告问题并重试。');
}

export async function generateReportInterpretation(reader,generateReport,user,id,version,input,onPack){
 assertReportQuestion(input);
 const pack=await reader.search(user,{assetId:id,version,question:input.question});
 onPack?.(pack.packHash);
 const result=(providerStatus,paragraphs=[])=>({schema:'rh-report-qa-generation.v1',status:pack.status,assetId:id,version,studyId:pack.binding.studyId,
  ...(pack.plan.reportRole?{scope:reportScopeCaption(pack.plan.reportRole)}:{}),providerStatus,generated:paragraphs.length>0,paragraphs,evidence:pack.evidence});
 const available=reportGenerationStatus(pack.binding,generateReport);
 if(available!=='available')return result(available);
 if(pack.status!=='ready')return result('no_evidence');
 const context=reportInterpretationPrompt(pack);
 if(!context)return result('unsupported_evidence');
 const revalidate=()=>reader.revalidate(user,pack);
 let response;
 try{
  response=await generateReport({user,binding:pack.binding,requestKey:input.requestKey,system:context.system,prompt:context.prompt,revalidate});
 }catch(error){
  const code=String(error?.code??error?.message??'').replace(/^ASSET_CATALOG_/,'');
  const providerStatus=new Map([['HUB_TOKEN_RECONCILIATION_PENDING','reconciliation_pending'],['TOKEN_QUOTA_EXCEEDED','quota_exceeded'],['REPORT_AI_OUTCOME_UNKNOWN','outcome_unknown'],
   ['REPORT_AI_PROVIDER_BALANCE','provider_balance'],
   ['REPORT_AI_UNAVAILABLE','unavailable'],['REPORT_AI_REQUEST_CONFLICT','request_conflict']]).get(code);
  if(!providerStatus&&String(error?.code).startsWith('ASSET_CATALOG_'))throw error;
  await revalidate();
  return result(providerStatus??'failed');
 }
 await revalidate();
 const paragraphs=parseReportInterpretation(response?.text,context.refs);
 return paragraphs?result('completed',paragraphs):result('output_rejected');
}
