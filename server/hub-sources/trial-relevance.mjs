import {extractClassification} from './publication-classification.mjs';
import {matchesHubQuery} from './search-projection.mjs';

// Resolve the two roles from the compiler's ordered topic, not from the
// typed question or assumptions about the order of dictionary matches.
export function trialFocus(plan){
 const task=plan?.agentTaskPlan;
 if(plan?.mode!=='mapped'||task?.task!=='research_topic_review'||task.evidenceFocus||
   typeof task.topicQuery!=='string'||task.designs?.length!==1||task.designs[0]!=='rct'||plan.conceptGroups?.length!==2)return null;
 const [intervention,condition]=task.topicQuery.split('干预');
 const group=name=>plan.conceptGroups.find(g=>g.zh===name);
 if(!group(intervention)||!group(condition))return null;
 const has=(name,text)=>matchesHubQuery({mode:'mapped',conceptGroups:[group(name)]},[text]);
 return {intervention:text=>has(intervention,text),condition:text=>has(condition,text)};
}

// Relevance signals are not quality grades. Limit inspection to exactly the
// authorized fields and prefix the synthesis will receive. Background mentions
// in a review, an animal paper or a protocol do not establish trial arms.
const activeArm=text=>text.replace(/(?:sham|mock|placebo|simulated|no|without)[ -]+(?:electro[ -]?|manual )?acupuncture|(?:假|模拟|安慰)(?:电针|针刺|针灸|艾灸)/giu,'');
const secondary=/\b(?:retracted|retraction|preprint|protocol|meta[- ]?analysis|review|case report|case series|non[- ]?randomi[sz]ed|post[- ]hoc|secondary analysis|retrospective|preclinical|mice|rats?|murine|animal|in vitro)\b|撤稿|预印本|非随机|方案|综述|系统评价|荟萃分析|个案|病例报告|动物|小鼠|大鼠|体外|回顾性/iu;
const indirect=/\b(?:comorbid(?:ity)?|combined with|add[- ]on|adjunctive?|post[- ]stroke|secondary to|complicated (?:by|with)|exploratory|associated with|subgroup|elderly|older adults?|adolescents?|children|perimenopausal|postpartum|post hoc|secondary outcome|secondary endpoint|as an adjunct)\b|青少年|儿童|绝经|更年期|产后|围产|老年|卒中|伴有|并存|继发|伴发|共病|合并|并发|联合|辨证分型|证型|征型|配合|辅助|增效|加用|探索性|亚组|次要结局|次要终点/iu;
const specialTitle=/型(?:抑郁症?|失眠|焦虑)|中风后|综合征|伴|合用|结合|术后|合治|合方|加减|合并|\b(?:augmen\w+|with comorbid|Parkinson[’'s]*|HIV|cancer)\b/iu;
const background=/\b(?:prior|previous|earlier|background|historically|formerly|reported|excluded|no |not |without |unrelated|previously|did not receive)\b|过往|以往|既往|排除|未接受|不采用|不包括|不纳入/iu;
const allocation=/\b(?:participants?|patients?|adults?|subjects?|individuals?|we)\b[^.;。]{0,145}\b(?:randomly (?:allocated|assigned|divided)|randomi[sz]ed (?:into|to|in))\b|(?:患者|受试者|参与者)[^。；]{0,90}随机(?:分配|分为|分组|入组)/iu;
const negation=/\b(?:non[- ]?randomi[sz]ed|not (?:a )?randomi[sz]ed|without randomi[sz]ation)\b|非随机|未随机|未采用随机/iu;
const restricted=/\b(?:rats?|mice|murine|in vitro|will be (?:randomi[sz]ed|assigned|recruited)|study protocol|we searched|this (?:systematic |narrative )?review)\b|小鼠|大鼠|拟纳入|将随机|本综述|检索数据库/iu;
export function trialSignal(focus,{title='',snippet='',snippetField}){
 const name=String(title??'');
 const abstract=snippetField==='abstract'?String(snippet).replace(/\s+/g,' ').slice(0,1200):'';
 const subject=focus.condition(name),method=focus.intervention(activeArm(name));
 const {claims}=extractClassification({title:name,abstract});
 const primary=!secondary.test(name)&&!restricted.test(abstract)&&!negation.test(abstract)&&
  !claims.some(c=>c.facet==='types'&&c.value!=='original');
 const own=abstract.split(/[。.;；]/u).filter(line=>!background.test(line));
 const trial=primary&&(own.some(line=>allocation.test(line))||
   claims.some(c=>c.facet==='designs'&&c.value==='rct')&&
   /randomi[sz]ed|\bRCT\b|随机/iu.test([name,...own].join(' ')));
 const target=subject||own.some(line=>focus.condition(line)&&
   /\b(?:patients?|participants?|adults?|subjects?) (?:diagnosed )?with\b|患者|受试者/iu.test(line));
 const arms=own.filter(line=>focus.intervention(line)&&
   /\b(?:allocated|assigned|received|randomi[sz]ed (?:into|to)|randomly divided)\b|治疗组|干预组|对照组|分组|给予/iu.test(line));
 const explicit=arms.some(line=>focus.intervention(activeArm(line)))||method&&!arms.length;
 const comparable=trial&&target&&explicit&&!!abstract;
 const otherCondition=name.replace(/(?:抑郁症|抑郁障碍|焦虑障碍|失眠症?|偏头痛|\b(?:depression|anxiety|insomnia|migraine)\b)/giu,term=>focus.condition(term)?'':term);
 const special=specialTitle.test(name)||/抑郁症|焦虑障碍|失眠症|\b(?:depression|anxiety|insomnia|migraine)\b/iu.test(otherCondition);
 const direct=comparable&&!special&&!indirect.test(name)&&!indirect.test(abstract)&&!secondary.test(abstract.slice(0,90));
 // Preserve indirect evidence for an honest explanation when there are no
 // target trials. Never present even the leading candidate as high quality.
 return direct?0:comparable?1:trial&&subject&&method?2:trial&&target?3:
  primary&&target&&explicit?4:subject&&method?5:subject?6:7;
}

export function orderAgentCandidates(candidates,plan,limit){
 const focus=trialFocus(plan);
 const ordered=candidates.map(candidate=>({...candidate,...focus&&{tier:trialSignal(focus,candidate.hit)}}))
  .sort((a,b)=>(focus?a.tier-b.tier:0)||(a.hit.searchRank??0)-(b.hit.searchRank??0));
 return ordered.slice(0,Math.min(20,limit));
}
