import {createResearchProjectsClient} from './research-projects-session.js';
import {readResearchDirectoryRange} from './research-directory-session.js';
const valid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
export function discoveryHubKey(){const key=new URLSearchParams(location.search).get('hubKey')||'lingshu-xinyu';if(!valid(key))throw Error('研究领域链接无效。');return key;}
export function discoveryHref(id,hubKey='lingshu-xinyu'){if(!valid(id)||!valid(hubKey))throw Error('研究机会链接无效。');return '/pages/o02/?'+new URLSearchParams({hubKey,opportunityId:id});}
export function safeDiscoverySource(value){try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}}
export function createHubDiscoveryClient({hubKey='lingshu-xinyu',fetchImpl=globalThis.fetch}={}){
 if(!valid(hubKey))throw Error('研究领域链接无效。');let epoch=0;
 const base='/api/hubs/'+encodeURIComponent(hubKey);
 async function request(path,{method='GET',body,signal}={}){
  const token=epoch;let response;
  try{response=await fetchImpl(base+path,{method,credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000),headers:{Accept:'application/json',...(body?{'Content-Type':'application/json','X-ResearchHub-Request':'session-v1'}:{})},...(body?{body:JSON.stringify(body)}:{})});}catch(cause){throw Object.assign(Error('连接中断，请重新读取后重试。'),{cause,unknown:method!=='GET'});}
  const data=await response.json().catch(()=>null);if(token!==epoch)throw Object.assign(Error('登录状态已变化，请重新读取。'),{name:'AbortError'});
  if(!response.ok)throw Object.assign(Error(data?.message||({401:'请登录后继续此操作。',403:'当前账号无权访问此内容。',404:'此内容不存在或已撤回。',409:'内容已有更新，请重新读取后核对。'})[response.status]||'暂时无法读取，请稍后重试。'),{status:response.status,unknown:method!=='GET'&&response.status>=500});
  if(!data||typeof data!=='object')throw Object.assign(Error('返回内容无法确认，请重新读取。'),{unknown:method!=='GET'});return data;
 }
 const path=(kind,id,admin=false)=>{if(!['opportunities','related-studies'].includes(kind)||id!=null&&!valid(id))throw Error('内容链接无效。');return (admin?'/discovery-admin/':'/')+kind+(id?'/'+encodeURIComponent(id):'');};
 return{async studyOptions(){const client=createResearchProjectsClient({fetchImpl});const result=await readResearchDirectoryRange(client.request,{count:100});return result.items.map(item=>{const id=new URL(item.links.overview??item.links.primary,'https://discovery.local').searchParams.get('studyId');return id&&item.capabilities.canOpenStudy?{id,title:item.title}:null;}).filter(Boolean);},invalidate(){epoch++;},async list(kind,{q='',page=1,pageSize=20,followed=false,signal,admin=false}={}){const params=new URLSearchParams({q,page:String(page),pageSize:String(pageSize),...(followed?{followed:'true'}:{})});const result=await request(path(kind,null,admin)+'?'+params,{signal});if(!Array.isArray(result.items)||!Number.isSafeInteger(result.total)||result.total<0)throw Error('列表返回内容无法确认，请重试。');return result;},async detail(kind,id,{signal,admin=false}={}){if(!valid(id))throw Error('内容链接无效，请从列表重新进入。');const result=await request(path(kind,id,admin),{signal});if(!result.item||result.item.id!==id)throw Error('内容返回不一致，请重新读取。');return result.item;},follow(id,followed){return request(path('opportunities',id)+'/follow',{method:'PUT',body:{followed}});},async save(kind,id,body){const result=await request(path(kind,id,true),{method:'PUT',body});if(result.item?.id!==id||!Number.isSafeInteger(result.item?.version)||result.item.version<=body.expectedVersion)throw Object.assign(Error('保存结果尚未确认，请先核对原记录。'),{unknown:true});return result;}};
}
// Resolve an uncertain write by reading the same identifier; never replay it.
export async function recoverDiscoveryWrite(api,kind,{id,expectedVersion}){
 if(!valid(id)||!Number.isSafeInteger(expectedVersion)||expectedVersion<0)throw Error('原操作无法核对，请重新读取。');
 try{const item=await api.detail(kind,id,{admin:true});if(!Number.isSafeInteger(item.version)||item.version<expectedVersion)throw Error('记录版本无法核对，请重新读取。');return{state:item.version>expectedVersion?'changed':'unchanged',item};}
 catch(error){if(error.status===404&&expectedVersion===0)return{state:'not-found',id};throw error;}
}
