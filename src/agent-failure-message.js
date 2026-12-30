const designFields={
 summary:'设计摘要',fit:'适用条件',bias:'偏倚分析',controls:'控制方法',limits:'研究局限',
 methodIds:'方法学依据',examples:'资料例证',missing:'待补充信息',options:'设计建议'
};
function designFailureMessage({field,optionNumber,reason,actualTokens}){
 const label=typeof field==='string'&&Object.hasOwn(designFields,field)?designFields[field]:'研究设计';
 const section=Number.isInteger(optionNumber)&&optionNumber>=1&&optionNumber<=5?`第 ${optionNumber} 项建议的${label}`:label;
 const usage=Number.isSafeInteger(actualTokens)&&actualTokens>=0?`本次已用 ${actualTokens.toLocaleString('zh-CN')} Token`:'本次用量尚未核实';
 const feedback=reason==='quantity'
  ?`${section}中的数量无法核实，研究设计未交付。问题已保留。可写明分组和比较指标，只问方法与局限。`
  :`${section}未通过核对，未交付研究设计。问题已保留。请明确研究对象与设计要求后再提问。`;
 return `${feedback}${usage}。不会自动重试，再次发送将另计用量。`;
}

export function agentFailureMessage(job){
 if(job?.status==='failed'&&job.errorCode==='KNOWLEDGE_CHAT_FAILED'&&job.designFailure)return designFailureMessage(job.designFailure);
 if(job?.errorCode==='KNOWLEDGE_CHAT_FAILED'&&job.errorMessage==='HUB_AGENT_NO_EVIDENCE')return '当前领域没有可用依据，或来源未通过核对。问题已保留，请核对资料范围。';
 if(job?.errorCode==='KNOWLEDGE_CHAT_FAILED'){
  if(job.status==='failed'&&job.errorMessage==='MODEL_USAGE_INVALID:missing_usage')return '模型未返回完整用量凭据，回答未交付。本次用量待核实，不会自动重试。请联系管理员核对，避免重复发送。';
  if(job.errorMessage==='HUB_ANSWER_NOT_DELIVERABLE:NUMERIC_BOUNDARY')return '回答含无法与依据核对的数值，未予展示。可改问定性结论和研究局限。模型已调用，不会自动重试。';
  if(job.status==='failed'&&job.synthesisFailure){
   const tokens=job.synthesisFailure.actualTokens;
   const usage=Number.isSafeInteger(tokens)&&tokens>=0?'本次已用 '+tokens.toLocaleString('zh-CN')+' Token。':'用量尚未核实。';
   return '未能生成可核对的完整回答。'+usage+'原问题已保留，不会自动重试。';
  }
  if(job.status==='failed'&&/^MODEL_ROUTE_UNAVAILABLE: deepseek-v4-pro:http_50[0234]$/.test(job.errorMessage))return '模型服务暂时不可用，回答未生成。问题已保留，不会自动重试。请先联系管理员核对本次用量，避免重复发送。';
  if(job.errorMessage==='SMART_INPUT_LIMIT')return '本批选段超过本次可用额度，未调用模型。可缩小范围后再试。';
  if(job.errorMessage==='HUB_TOPIC_EMPTY')return '当前获准使用的资料中没有匹配项。问题已保留，未调用模型。可换用疾病和干预的规范名称，或核对资料授权。';
  if(job.errorMessage==='RESEARCH_INDEX_UNAVAILABLE')return '本次论文索引读取失败，未核实检索结果。问题已保留，可稍后重新检索。';
  if(job.errorMessage==='RESEARCH_DATE_UNVERIFIED')return '未能核对指定时间内的题录。请检查日期范围。';
  if(job.errorMessage==='RESEARCH_FILTER_EMPTY')return '上一批资料中没有符合筛选条件的可读摘要。原清单已保留，未重新联网。';
  if(job.errorMessage==='RESEARCH_NO_ABSTRACT')return '本次未取得足以回答问题的论文摘要。未调用模型，请补充原文或调整检索范围。';
  if(job.errorMessage==='SMART_NO_RECORD')return '本次公开检索未找到可核对的记录。请核对检索词或提供原站链接。';
  if(/^SMART_(?:SEARCH_UNAVAILABLE|READER_UNAVAILABLE|READ_NOT_EXECUTED|NO_PAGE_EVIDENCE|EXECUTION_FAILED)$/.test(job.errorMessage))return '本次未取得可核对的网页依据。可以提供公开原站链接再试。已调用的模型可能产生用量，不会自动重试。';
 }
 if(job?.errorCode==='HUB_TOKEN_RECONCILIATION_PENDING')return '近期连续两次调用的用量待核实，本次未发起模型请求。请稍后再试或联系管理员。';
 if(job?.errorCode==='TOKEN_QUOTA_EXCEEDED')return 'Token 额度不足，本次未交付回答。请联系管理员补充或核对额度后，再手动发送；问题已保留，不会自动重试。';
 if(job?.errorCode==='HUB_LITERATURE_PLAN_CLARIFICATION'&&typeof job.errorMessage==='string'&&job.errorMessage.length<=300)return '需要补充：'+job.errorMessage+' 问题已保留，请补充后发送；不会自动重试。';
 return '本次未交付回答；问题已保留，不会自动重试。';
}
