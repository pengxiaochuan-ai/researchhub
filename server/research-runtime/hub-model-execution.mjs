import {runOpenCodeSynthesis} from '../ai-agent/opencode-synthesis.mjs';

// The existing fixed-evidence harness owns completion. Its control traffic must
// stay outside the Provider fence, which admits only the bound model callback.
export function executeHubModel({complete,modelCall,authorize,root,tenantId,signal,timeoutMs,runSynthesis=runOpenCodeSynthesis}){
 return runSynthesis({root,tenantId,instruction:complete[0].content,text:complete[1].content,signal,...(timeoutMs===undefined?{}:{timeoutMs}),authorize,completionMode:'persisted-final',providerCall:modelCall});
}
