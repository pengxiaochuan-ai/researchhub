const validId=value=>typeof value==='string'&&/^[\w-]{1,160}$/.test(value);
export function agentReference(token){
 if(typeof token!=='string'||!/^[\w-]{64,2048}$/.test(token))throw Error('研究起点链接无效，请从岐研 AI 重新进入。');
 return token;
}
export async function agentRequest(path,body,fetchImpl=globalThis.fetch){
 const response=await fetchImpl('/api/research-projects/'+path,{
  method:'POST',mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
  headers:{'Content-Type':'application/json','X-ResearchHub-Request':'session-v1'},body:JSON.stringify(body)
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data)throw Error(data?.message||'暂时无法核对原回答，请返回岐研 AI 重试。');
 return data;
}
export async function openAgentProjectDraft(ref,{plan=false,fetchImpl,navigate=href=>location.assign(href)}={}){
 const {sessionId,messageId,version,studyGroupId,researchProjectId}=ref;
 if(![studyGroupId,researchProjectId,sessionId,messageId].every(validId))throw Error('无法核对研究范围，请回到当前会话后再试。');
 const data=await agentRequest('agent-handoff',{purpose:plan?'plan':'project',sessionId,messageId,version,studyGroupId,researchProjectId},fetchImpl);
 const sourceAgentResult=agentReference(data.token);
 const params=plan?{studyGroupId,researchProjectId,sourceAgentResult}:{researchCreation:'1',sourceAgentResult};
 navigate('/pages/'+(plan?'k01':'q01')+'/?'+new URLSearchParams(params));
}
export function prefillAgentProject(current,source,previous){
 const next={...current,pico:{...current.pico}};
 for(const field of ['title','question','hubKey'])if(current[field]===(previous?.[field]??''))next[field]=source[field]??'';
 for(const k of ['p','i','c','o'])if(current.pico[k]===(previous?.pico?.[k]??''))next.pico[k]=source.pico?.[k]??'';
 return next;
}
