import {assessPassages} from '../server/ai-agent/trial-passages.mjs';

const plain=t=>String(t??'').normalize('NFKC').replace(/&lt;|&gt;/gi,s=>s.toLowerCase()==='&lt;'?'<':'>').replace(/<\/?(?:i|em|sup|sub|b)>/ig,'').replace(/&amp;/gi,'&');
const norm=t=>plain(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const doi=t=>plain(t).toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,'').replace(/[.,;:]+$/,'');
const reject=message=>{throw Error(message);};
const end=/^\s*(?:references(?: and notes)?|bibliography|参考文献|literature cited)\s*[:：]?\s*$/im;

// Only inspect the article header. A DOI in a reference or in the filename
// is not evidence of the identity of the submitted paper.
export function identify(pages,papers){
 const head=plain(pages[0]).split(end)[0].split(/\n\s*(?:abstract|摘要|introduction|background|引言)\s*[:：]?\s*(?:\n|$)/i)[0].slice(0,2200);
 if(/\b(?:corrigendum|erratum|retraction|retracted|study protocol|trial protocol|supplementary (?:material|appendix)|systematic review|meta-analysis)\b|勘误|撤稿|研究方案/i.test(head.split(/【\s*摘/)[0])||/^protocol for/im.test(head))reject('请提供试验结果原文，核对是否为更正、综述或方案。');
 const explicit=plain(pages[0]).split(end)[0].slice(0,6500).split('\n').filter(l=>/\bdoi\s*[:：】]|doi\.org\//i.test(l));
 const headerIds=[head,...explicit].join('\n').replace(/[⁃‐‑–]/g,'-').replace(/ *([./-]) */g,'$1');
 const ids=new Set((headerIds.match(/10\.\d{4,9}\/[-._;()/:a-z0-9]+/ig)||[]).map(doi));
 const pmids=new Set([...head.matchAll(/\bPMID\s*[:：]?\s*(\d{1,9})\b/ig)].map(m=>m[1]));
 const title=norm(head.split(/【\s*ABSTRACT/i)[0]);
 const matches=papers.filter(p=>norm(p.title).length>=24&&title.includes(norm(p.title)));
 if(matches.length!==1||ids.size>1||pmids.size>1)reject('首页未唯一匹配本回答的题名，请核对原文及版次。');
 const paper=matches[0];
 if((ids.size&&paper.doi&&!ids.has(doi(paper.doi)))||(pmids.size&&!pmids.has(paper.pmid))||
    papers.some(p=>p!==paper&&p.doi&&ids.has(doi(p.doi))))reject('题名与文献编号冲突，请核对版本。');
 if(paper.doi&&!ids.size&&!pmids.size)reject('缺少可核对的 DOI 或 PMID，请选择含编号的出版版本。');
 return {paper,basis:['首页题名',...(ids.has(doi(paper.doi))?['DOI']:[]),...(pmids.size?['PMID']:[])].join(' + ')};
}

const methods=/^(?:(?:subjects|materials|patients|participants|study design) (?:and|&) )?(?:methods?|methodology|participants|study design|研究方法|对象与方法|材料与方法|资料与方法|一般资料|临床资料|研究对象|方法)$/i;
const results=/^(?:results|findings|study results|结果|研究结果|试验结果)$/i;
const limits=/^(?:strengths and limitations|limitations?|局限性)$/i;
const discussion=/^(?:discussion|conclusions?|讨论|结论)$/i;
const fallback={
 population:/纳入标准|入选标准|入组标准|入组患者|eligibility|criteria for inclusion|patients (?:aged|diagnosed)/i,
 intervention:/干预组|观察组|试验组|治疗组|(?:received|given|administered).{1,70}(?:treatment|intervention|supplement|capsule)/i,
 comparator:/对照组|安慰剂|假针|placebo|sham |control group/i,
 outcomes:/主要结局|疗效指标|评价指标|观察指标|量表|评分|睡眠质量指数|questionnaire|assessed (?:by|using)|outcome measures?/i,
 limitations:/局限|不足|limitation/i,
 randomization:/随机数|随机分|分配隐藏|密封信封/,
 deviations:/依从性|意向性分析|交叉治疗|偏离方案/,
 missing:/失访|脱落|中途退出|缺失数据/,
 measurement:/盲法|盲态|自评|自填/,
 reporting:/注册号|试验注册|预先设定|事后分析/
};
export function extractPdfEvidence(pages,papers){
 if(pages.length<2||pages.join('').replace(/\s/g,'').length<1200)reject('未读到足够正文，请选择完整、可复制文字的 PDF。');
 const identity=identify(pages,papers);
 // Never normalize circled list markers, exponents, units or numeric values.
 const sections=pages.map(t=>t.replace(/[\u2f00-\u2fd5]/g,c=>c.normalize('NFKC')));
 const rows=[];
 const numbered=sections.some(t=>/^1[.、\s]+(?:临床资料|资料与方法|对象与方法)\s*$/m.test(t));
 let started=!numbered;
 let area='',buffer='',start=0;
 const flush=()=>{
  if(area&&buffer){
   const location='PDF 第 '+start+(start!==page?'–'+page:'')+' 页';
   const text=buffer.replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu,'$1');
   for(const quote of text.split(/(?<=[。！？])\s*|(?<=[.!?])\s+(?=[A-Z0-9])/u)){
    if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(quote)||quote.length<10||quote.length>620||/et al\.|previous studies|prior trials?|既往研究/i.test(quote))continue;
    const limitation=area==='discussion'&&/study.{0,50}limitations?|limitations? (?:of|include)|本研究.{0,35}(?:局限|不足)/i.test(quote);
    if(area!=='discussion'||limitation)rows.push({quote,location,area:limitation?'limitations':area,title:''});
   }
  }
  buffer='';
 };
 let page=1;
 scan:for(const [i,raw] of sections.entries()){
  page=i+1;
  for(const line of raw.split('\n').map(l=>l.trim()).filter(Boolean)){
   const heading=line.replace(/(\d)\s*\.\s*(?=\d)/g,'$1.').replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu,'$1').replace(/^\d+(?:\.\d+)*[.、\s]+/,'').replace(/[：:]$/,'').trim();
   if(!started){if(!/^1[.、\s]+(?:临床资料|资料与方法|对象与方法)$/.test(line))continue;started=true;}
   if(end.test(heading)){flush();break scan;}

   const next=methods.test(heading)?'methods':results.test(heading)?'results':limits.test(heading)?'limitations':discussion.test(heading)?'discussion':null;
   if(next&&!(area==='results'&&next==='methods')){flush();area=next;continue;}
   if(!area||/^\d+$/.test(line))continue;
   if(/^\d+(?:\.\d+)+\s+[\p{Script=Han}]/u.test(line)&&!/^([\d.]+\s*)?(?:观察指标|主要结局指标)$/.test(buffer)||/^(?:对\s*照|治\s*疗)\s*组\s*[:：]/.test(line))flush();
   if(/^(?:[\d.]+\s*)?[\p{Script=Han}]{1,8}组$/u.test(line)){flush();}
   if(!buffer)start=page;
   buffer+= (buffer?' ':'')+line;
   if(/[.。!?！？]$/.test(line)||buffer.length>3500)flush();
  }
  flush();
 }
 const body=rows.filter(r=>r.area==='methods'||r.area==='results');
 if(!['methods','results'].every(key=>body.some(r=>r.area===key))||
   body.reduce((sum,r)=>sum+r.quote.length,0)<600||!body.some(r=>r.area==='results'&&!r.location.endsWith('第 1 页')))
   reject('未能分开定位方法与结果，请核对是否为摘要、扫描件或不完整正文。');
 const eligible=rows.filter(r=>!/剔除标准|脱落标准|排除标准|退出标准|中止标准/.test(r.quote));
 const review=assessPassages(eligible.filter(r=>!numbered||!/^[a-zA-Z]/.test(r.quote)));
 if(!review)reject('未能定位正文证据。');
 const arms=eligible.filter(r=>r.area==='methods'&&/^(?:[\d.]+\s*)?(?:针刺|西药|治疗|观察|试验|干预|对照|药物|假针刺|安慰剂|常规|联合治疗)组/u.test(r.quote)&&r.quote.length>12);
 const indicators=eligible.filter(r=>r.area==='methods'&&/^([\d.]+\s*)?(?:主要结局指标|观察指标)/.test(r.quote));
 const targets={intervention:arms.find(r=>!/假针|对照|安慰剂|西药|药物组/.test(r.quote.slice(0,12))),comparator:arms.find(r=>/对照|安慰剂|西药|假针|药物组/.test(r.quote.slice(0,12))),outcomes:indicators.find(r=>/主要结局指标/.test(r.quote))||indicators[0]||eligible.find(r=>r.area==='methods'&&!/标准|病例选择/.test(r.quote)&&/评分方法|量表|睡眠质量指数|评分|疗效判定|评定工具/.test(r.quote))};
 for(const f of review.fields){
  const r=targets[f.key];
  if(r){f.quote=r.quote;f.location=r.location;}
 }
 const preferred={
  intervention:/intervention group[, ]{1,3}(?:which |subjects |patients |participants )?(?:will |was |were )?(?:receiv|given|treated)|(?:治疗组|观察组|干预组)(?:患者)?(?:在|予|采用|给予|取穴|接受|进行)/i,
  comparator:/control group (?:received|maintained|was given)|(?:control|placebo) group.{0,75}(?:received placebo|placebo capsules?)|(?:对照组|安慰剂组)(?:患者)?(?:予|给予|采用|接受|进行|口服)/i,
  measurement:/(?:assessors?|evaluators?|raters?).{0,50}(?:blind|mask)|(?:blind|mask).{0,40}(?:assessors?|evaluators?|raters?)/i,
  missing:/lost to follow|dropped out|withdrawals?/i
 };
 for(const f of [...review.fields,...review.domains]){
  const best=eligible.find(r=>!targets[f.key]&&preferred[f.key]?.test(r.quote)&&!/exclusion criteria|sample size|排除标准/i.test(r.quote));
  if(best&&!f.assessment){f.quote=best.quote;f.location=best.location;}
  if(f.key==='intervention'&&/^.{0,30}placebo group:/i.test(f.quote)){f.quote='';f.location='';}
  if(f.key==='measurement'&&/exclusion criteria/i.test(f.quote)){
   f.quote='';f.location='';f.assessment='依据不足';f.reason='核实目标结局的测量方式和评估者盲法。';
  }
  if(best&&f.assessment&&!f.location){f.quote=best.quote;f.location=best.location;f.assessment='有正文线索，待核实';}
 }
 for(const f of [...review.fields,...review.domains]){
  if(f.key==='missing'){
   const actual=eligible.find(r=>r.area==='results'&&/脱落|失访|剔除|退出|未完成|中途停药/.test(r.quote)&&!/预期|预计|预计脱落|计算样本/.test(r.quote));
   if(actual){f.quote=actual.quote;f.location=actual.location;f.assessment='有结果线索，待核实';f.reason='请核对各组实际退出与该项测量的缺失情况。';}
  }
  if(f.location||!fallback[f.key])continue;
  const evidence=eligible.find(r=>(f.key==='limitations'?r.area==='limitations':f.assessment?(f.key==='missing'?r.area==='results':r.area!=='discussion'):r.area==='methods')&&(f.key!=='outcomes'||!/标准/.test(r.quote))&&fallback[f.key].test(r.quote)&&!/^.{0,30}placebo group:/i.test(r.quote));
  if(evidence){
   f.location=evidence.location;f.quote=evidence.quote;
   if(f.assessment)f.assessment='有正文线索，待核实';
  }
 }
 const candidates=body.filter(r=>r.area==='results'&&/\d/.test(r.quote)&&/group|difference|improv|score|effect|change|compared|组|评分|差异|改善/i.test(r.quote))
  .slice(0,80).map(({quote,location})=>({quote,location}));
 return {...identity,...review,arms:arms.map(({quote,location})=>({quote,location})),candidates,pages:pages.length,crossover:/cross[- ]?over|交叉试验|交叉设计/i.test(pages.slice(0,3).join('\n'))};
}

export const riskLabels=['待核实','低风险','有些担忧','高风险'];
export function summarizeRisk(domains,judgments,combined=''){
 if(domains.length!==5||new Set(domains.map(d=>d.key)).size!==5)return riskLabels[0];
 const grades=domains.map(({key})=>{
  const j=judgments[key];
  return j?.reason?.trim()&&j?.basis?.trim()&&riskLabels.includes(j.grade)?j.grade:riskLabels[0];
 });
 if(grades.includes(riskLabels[0]))return riskLabels[0];
 if(grades.includes(riskLabels[3])||grades.filter(v=>v===riskLabels[2]).length>1&&combined.trim())return riskLabels[3];
 return grades.includes(riskLabels[2])?riskLabels[2]:riskLabels[1];
}

// Match the investigator's exact outcome and time independently. Do not assume
// that an acronym, time point, group contrast or effect was intended.
export function resultLinks(candidates=[],target){
 const term=norm(target.outcome);
 const time=String(target.time??'').replace(/\s/g,'').toLowerCase();
 if(!term||!time)return [];
 return candidates.filter(c=>norm(c.quote).includes(term)).map(c=>{
  const text=c.quote.toLowerCase().replace(/\s/g,'');
  let start=text.indexOf(time);
  while(start>=0&&/\d/.test(time[0])&&start>0&&/\d/.test(text[start-1]))start=text.indexOf(time,start+1);
  return {...c,timeFound:start>=0};
 }).sort((a,b)=>Number(b.timeFound)-Number(a.timeFound)).slice(0,4);
}
