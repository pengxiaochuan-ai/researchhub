import {articleAiHref,hubAiHref} from './article-ai-session.js';
import {createKnowledgeClient} from './knowledge-session.js';

const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
const pair=({studyGroupId,researchProjectId})=>({studyGroupId,researchProjectId});
export const historyKey=scope=>scope.studyGroupId+'/'+scope.researchProjectId;

// The account's current memberships are also the only source of project labels.
export function historyProjects(user){
  const options=new Map(),counts=new Map();
  for(const group of user?.studyGroups??[]){
    for(const project of group.researchProjects){
      if(!validId(group.id)||!validId(project.id))continue;
      const option={studyGroupId:group.id,researchProjectId:project.id,group:group.name,label:project.name};
      options.set(historyKey(option),option);
      counts.set(option.label,(counts.get(option.label)??0)+1);
    }
  }
  for(const p of options.values())if(counts.get(p.label)>1)p.label=p.label+' · '+p.group;
  return options;
}
export function historyBody(page,input,project){
  const keyword=input.trim();
  return {page,limit:20,...(keyword?{keyword}:{}),...(project?pair(project):{})};
}
export function historyHref(row){
  if(!validId(row.id)||!validId(row.studyGroupId)||!validId(row.researchProjectId))throw Error('会话归属无效');
  if(row.kind==='article')return articleAiHref(row.recordId,row.recovery,{...pair(row),articleSessionId:row.id});
  if(row.kind!=='hub')throw Error('会话类型无效');
  return hubAiHref(row.id,undefined,pair(row));
}
export function historyPage(result,projects,page,filter){
  if(result?.page!==page||!Array.isArray(result.items)||result.items.length>20||typeof result.hasMore!=='boolean')throw Error('会话结果无效');
  for(const row of result.items){
    const project=projects.get(historyKey(row));
    if(!project||(filter&&historyKey(filter)!==historyKey(row)))throw Object.assign(Error('课题权限已变更'),{status:403});
    historyHref(row);
  }
  return {items:result.items,hasMore:result.hasMore,page,...(result.unavailable===true?{unavailable:true}:{})};
}
export function historyActionClient(row,fetchImpl){
  return createKnowledgeClient({scope:()=>pair(row),fetchImpl});
}
