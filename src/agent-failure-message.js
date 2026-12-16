export function agentFailureMessage(job){
 if(job?.errorCode==='TOKEN_QUOTA_EXCEEDED')return 'Token 额度不足，本次未交付回答。请联系管理员补充或核对额度后，再手动发送；问题已保留，不会自动重试。';
 if(job?.errorCode==='HUB_LITERATURE_PLAN_CLARIFICATION'&&typeof job.errorMessage==='string'&&job.errorMessage.length<=300)return '需要补充：'+job.errorMessage+' 问题已保留，请补充后发送；不会自动重试。';
 return '本次未交付回答；问题已保留，不会自动重试。';
}
