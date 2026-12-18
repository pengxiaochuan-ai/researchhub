export function agentFailureMessage(job){
 if(job?.errorCode==='KNOWLEDGE_CHAT_FAILED'&&job.errorMessage==='HUB_AGENT_NO_EVIDENCE')return '当前领域没有可用依据。请保留必要条件，改用明确的主题词提问。查找公开资料可开启智能搜索，请勿输入私人资料。';
 if(job?.errorCode==='KNOWLEDGE_CHAT_FAILED'){
  if(job.errorMessage==='HUB_ANSWER_NOT_DELIVERABLE:NUMERIC_BOUNDARY')return '回答含无法与依据核对的数值，未予展示。可改问定性结论和研究局限。模型已调用，不会自动重试。';
  if(job.errorMessage==='SMART_NO_RECORD')return '本次公开检索未找到可核对的记录。请核对检索词或提供原站链接。';
  if(/^SMART_(?:SEARCH_UNAVAILABLE|READER_UNAVAILABLE|READ_NOT_EXECUTED|NO_PAGE_EVIDENCE|EXECUTION_FAILED)$/.test(job.errorMessage))return '本次未取得可核对的网页依据。可以提供公开原站链接再试。已调用的模型可能产生用量，不会自动重试。';
 }
 if(job?.errorCode==='TOKEN_QUOTA_EXCEEDED')return 'Token 额度不足，本次未交付回答。请联系管理员补充或核对额度后，再手动发送；问题已保留，不会自动重试。';
 if(job?.errorCode==='HUB_LITERATURE_PLAN_CLARIFICATION'&&typeof job.errorMessage==='string'&&job.errorMessage.length<=300)return '需要补充：'+job.errorMessage+' 问题已保留，请补充后发送；不会自动重试。';
 return '本次未交付回答；问题已保留，不会自动重试。';
}
