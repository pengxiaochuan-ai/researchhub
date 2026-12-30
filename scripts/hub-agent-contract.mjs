import {readPlatformGuide} from '../server/research-runtime/platform-guide.mjs';
import {guideMarker,guideText} from '../server/research-runtime/assistant-introduction.mjs';
import {isPrivateMaterialSession} from '../server/ai-agent/private-material-context.mjs';
// Hub evidence has a distinct persisted provenance even though the unchanged
// old Orchestrator exposes only its fixed kb_search tool slot.
import {isDeepStrictEqual} from 'node:util';
export const HUB_CONTEXT_KEY='hub:lingshu-xinyu';
export const HUB_CONVERSATION_PREFIX=HUB_CONTEXT_KEY+':conversation:';
export const isHubConversation=contextKey=>contextKey===HUB_CONTEXT_KEY||typeof contextKey==='string'&&/^hub:lingshu-xinyu:conversation:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(contextKey);
export const HUB_TOOL_KB_ID='rh_hub_lingshu_xinyu';
// Scope is fixed by the server, not inferred from words such as “不新增”.
export const hubCoreQuestion='请依据当前授权资料回答科研问题。';
export function bindHubSynthesisQuestion(messages,question){
 const prefix='用户问题：'+hubCoreQuestion+'\n';
 if(messages.length!==2||messages[0]?.role!=='system'||typeof messages[0].content!=='string'||messages[1]?.role!=='user'||!messages[1].content?.startsWith(prefix))throw Error('HUB_SYNTHESIS_INPUT_CHANGED');
 const trialList=/(?:随机(?:对照|分组|临床)?(?:试验|研究)|随机对照|\bRCTs?\b)/i.test(question)&&
  /哪些|列(?:出|举)|有什么|有无|证据|来源|质量|介绍|概述|总结|文献|比较/.test(question);
 const numbers=/样本量|多少|年份|统计量|数值|疗程|效应量|人数|例数|数量|几(?:篇|例|年|项|次)|百分比|发生率|有效率|置信区间|评分|分值|剂量|频率|时长|持续时间|发表时间|注册号|数目|具体数据|均值|标准差|[pP]\s*值|\b(?:CI|OR|RR|HR|SMD|DOI|PMID)\b/i.test(question);
 return [{...messages[0],content:messages[0].content+'\n'+[
  'Hub固定来源引用规则：每个实质结论须引用下方工具证据中已有的[n]来源标识，例如[1]；不得编造、遗漏或使用越界来源编号。',
  '本轮只检索了已授权领域资料，主题匹配不证明日期、诊断或试验类型符合。问到近期进展时明确检索范围，不声称已检索最新公开文献。',
  '只陈述本轮工具证据支持的事实。资料未报告的年份、样本量、疗程、阈值或统计结果须明确写“未报告”，不得凭常识补全、计算或改写数值。',
  ...(trialList?[
   '逐篇核对目标人群、实际干预、对照方式与是否随机。分开说明联合干预与特定人群。明确区分直接试验、综述与间接线索，不把随机设计等同高质量。未见分配隐藏、盲法或失访资料时说明质量尚不能确定。每段只对应该篇资料并紧跟对应来源标记，不引用其他论文的条件。',
  ]:[]),
  ...((trialList||/研究(?:关注|现状|进展|局限|重点)|证据局限|缺少依据|概述|简要说明/.test(question))&&!numbers?[
   '本题只作定性概述。用简短中文段落说明研究关注的问题、证据范围及不能推出的结论。不要写样本量、时间、年份、统计结果、百分比、注册号、量表编号、论文题名或任何数量。唯一允许的数字是单独的证据标记，例如[1][2]。不要使用编号列表、范围或合并标记。来源不足时说明局限。',
  ]:[]),
  '注册资料只代表登记信息，不能据此推定研究已完成或干预有效；不足以作答时明确局限，仍用原来源编号标注已有依据。',
 ].join('\n')},{...messages[1],content:'用户问题：'+question+'\n'+messages[1].content.slice(prefix.length)}];
}
export const isHubSession=session=>isPrivateMaterialSession(session)||isHubConversation(session?.contextKey)||session?.contextKey?.startsWith('hub-article:')===true;

export function assertHubToolResult(result){
  const sources=result?.meta?.sources;
  if(result?.mutated!==false||result?.meta?.toolName!=='hub_source_search'||
      !Array.isArray(sources)||sources.length<1||sources.length>20||
      !sources.every(source=>(/^rhsr-[a-f0-9]{40}$/.test(source?.sourceRecordId??'')&&!source?.externalDocumentId&&!source?.pmcRecordId||
        /^rhed-[a-f0-9]{40}$/.test(source?.externalDocumentId??'')&&!source?.sourceRecordId&&!source?.pmcRecordId||
        /^pmc-PMC[1-9][0-9]{0,10}$/.test(source?.pmcRecordId??'')&&!source?.sourceRecordId&&!source?.externalDocumentId)&&
        /^[a-f0-9]{64}$/.test(source?.snippetHash??'')&&!('docId'in source))||
      !String(result.result??'').startsWith('[1]'))throw new Error('HUB_AGENT_NO_EVIDENCE');
  return sources;
}

export const hubAnswerProvenance=(sources,tools,articleEvidence)=>{
  if(articleEvidence&&(sources.length!==1||!isDeepStrictEqual(sources[0],articleEvidence.source)))throw Error('ARTICLE_EVIDENCE_CHANGED');
  return {
  hubSources:sources,hubTools:tools,sourceType:new Set(sources.map(source=>source.externalDocumentId
    ? 'hub-reviewed-external-metadata':source.pmcRecordId?'hub-reviewed-pmc-article':'hub-reviewed-publication')).size>1
    ? 'hub-reviewed-mixed'
    : sources[0]?.externalDocumentId?'hub-reviewed-external-metadata'
      : sources[0]?.pmcRecordId?'hub-reviewed-pmc-article':'hub-reviewed-publication',
  answerScope:articleEvidence?'fixed-reviewed-article':'current-reviewed-hub',sourcePolicy:'rh-hub-reviewed-source-v1',syntheticOnly:true,
  ...(articleEvidence?{articleEvidence}:{}),
};};

export async function projectHubMessages(messages,checkSources,user){
  const projected=[];
  for(const message of messages){
    if(message.role!=='assistant'){projected.push(message);continue;}
    const guide=readPlatformGuide(message,user);
    if(guide){
      projected.push({...message,content:guide.text,meta:{sourceStatus:'current',platformGuide:guide.links,guideRoute:message.meta.provenance.guideRoute}});
      continue;
    }
    // Only this exact authored guide is independent of research sources, including in history search.
    if(message.meta?.provenance?.studyLookup===guideMarker&&message.content===guideText){
      projected.push({...message,content:guideText,meta:{sourceStatus:'current',assistantGuide:true}});
      continue;
    }
    const sources=message.meta?.provenance?.hubSources??[];
    let current=sources.length>0;
    if(current)try{await checkSources(sources);}catch{current=false;}
    projected.push(current?{...message,meta:{...message.meta,sourceStatus:'current'}}:
      {...message,content:'该 Hub 回答的来源已撤回、变更或访问授权已失效，原回答与来源不再交付。',meta:{sourceStatus:'restricted'}});
  }
  return projected;
}
