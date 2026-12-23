import {isSyndromeTopic} from '../ai-agent/syndrome-topic.mjs';
import {compileTopicReview} from '../ai-agent/research-question.mjs';
import {compileHubQuery} from './search-query-plan.mjs';
import {AGENT_QUESTION_MAX_CHARACTERS} from '../../src/agent-question.js';
// Only task wrappers may disappear. The shared catalogue query parser remains
// authoritative for topics, unknown diseases, negations, years and operators.
export function compileAgentQuestion(query,dictionary){
 const original=compileHubQuery(query,dictionary,{maxCharacters:AGENT_QUESTION_MAX_CHARACTERS});
 const design=query.trim().match(/^(?:请帮我|请)?(?:梳理|总结|归纳)(.+?)(?:研究中常见的研究设计|研究常见的研究设计|常见的研究设计)(?:[，,](?:并)?列出(?:可回看的)?(?:资料来源|参考来源|来源))?[。？?]?$/u);
 const overview=query.trim().match(/^(?:请帮我|请)?(?:根据本领域资料[，,]?|依据当前资料[，,]?)?(?:简要)?(?:说明|概述|总结|梳理|介绍|归纳)(.+?)(?:研究关注的问题|的研究进展|的研究现状|相关研究|的研究重点|的研究局限)(?:[，,](?:并)?指出(?:哪些结论仍缺少依据|证据局限|资料局限))?(?:[，,](?:并)?(?:标出|列出|提供)(?:可核对的|可回看的)?(?:资料来源|参考来源|来源|依据))?[。？?]?$/u);
 const match=design??overview;
 if(!match||match[1].trim().length<2){
  return original.mode==='literal' ? compileTopicReview(query,dictionary)??original : original;
 }
 const topic=match[1].trim().replace(/^(针灸|针刺|艾灸)(?:干预|治疗)/u,'$1 ');
 // Preserve the literal disease name as its own required group. Do not
 // expand it to the broader mood term, or override any catalogue decision.
 const exact=overview&&topic.includes('抑郁症')&&!dictionary.terms.some(t=>t.zh==='抑郁症'||t.zh==='抑郁'&&!t.enabled);
 const terms=exact?[...dictionary.terms,{id:'literal:抑郁症',zh:'抑郁症',en:[],enabled:true}]:dictionary.terms;
 const plan=compileHubQuery(topic,{...dictionary,terms},{maxCharacters:AGENT_QUESTION_MAX_CHARACTERS});
 if(plan.mode!=='mapped')return isSyndromeTopic(query)?compileTopicReview(query,dictionary)??original:original;
 return {...plan,originalQuery:query,agentTaskPlan:{schema:'hub-agent-question-plan.v1',task:design?'research_design_overview':'research_topic_overview',topicQuery:topic,originalQuestion:query}};
}
