import{runOpenCodeSynthesis}from'../ai-agent/opencode-synthesis.mjs';
// Harness control traffic must stay outside the Provider AsyncLocalStorage fence.
// Only the exact DeepSeek request enters modelExecution/accounting.
export async function executeArticleModel({enabled,complete,modelCall,authorize,root,tenantId,signal,runSynthesis=runOpenCodeSynthesis}){
 if(!enabled)return modelCall(complete);
 return runSynthesis({root,tenantId,instruction:complete[0].content,text:complete[1].content,signal,authorize,completionMode:'persisted-final',providerCall:modelCall});
}
