import {compileHubQuery} from './search-query-plan.mjs';
import {AGENT_QUESTION_MAX_CHARACTERS} from '../../src/agent-question.js';
// Only task wrappers may disappear. The shared catalogue query parser remains
// authoritative for topics, unknown diseases, negations, years and operators.
export function compileAgentQuestion(query,dictionary){
 const original=compileHubQuery(query,dictionary,{maxCharacters:AGENT_QUESTION_MAX_CHARACTERS});
 const match=query.trim().match(/^(?:请帮我|请)?(?:梳理|总结|归纳)(.+?)(?:研究中常见的研究设计|研究常见的研究设计|常见的研究设计)(?:[，,](?:并)?列出(?:可回看的)?(?:资料来源|参考来源|来源))?[。？?]?$/u);
 if(!match)return original;
 const topic=match[1].trim().replace(/^(针灸|针刺|艾灸)(?:干预|治疗)/u,'$1 ');
 const plan=compileHubQuery(topic,dictionary,{maxCharacters:AGENT_QUESTION_MAX_CHARACTERS});
 if(plan.mode!=='mapped')return original;
 return {...plan,originalQuery:query,agentTaskPlan:{schema:'hub-agent-question-plan.v1',task:'research_design_overview',topicQuery:topic,originalQuestion:query}};
}
