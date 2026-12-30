import {hubHistoryQuery,projectHubHistoryPage} from '../../scripts/hub-conversation-history.mjs';
import {assertHubAgent} from '../hub-sources/visible-repository.mjs';

const invalid=()=>{throw Object.assign(Error('会话筛选条件无效，请重新选择课题或缩短搜索词。'),{status:400,code:'HUB_HISTORY_INVALID'});};
const denied=()=>{throw Object.assign(Error('当前会话范围不可用，请重新选择课题。'),{status:403,code:'HUB_HISTORY_FORBIDDEN'});};
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
const fields=['page','limit','keyword','studyGroupId','researchProjectId'];

export function historySearchInput(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!fields.includes(k)))invalid();
 const {page=1,limit=20,keyword='',studyGroupId,researchProjectId}=input;
 if(!Number.isSafeInteger(page)||page<1||page>10000||!Number.isSafeInteger(limit)||limit<1||limit>50||
    typeof keyword!=='string'||/[\u0000-\u001f\u007f]/u.test(keyword)||[...keyword.trim()].length>100)invalid();
 if((Object.hasOwn(input,'studyGroupId')||Object.hasOwn(input,'researchProjectId'))&&(!validId(studyGroupId)||!validId(researchProjectId)))invalid();
 return {page,limit,keyword:keyword.trim(),studyGroupId,researchProjectId};
}

// Each session/message/audit row is protected by project RLS. Never use
// elevated queries or OR together project IDs inherited from the client.
async function bind(db,u,project=''){
 await db.$executeRawUnsafe("SELECT set_config('app.account_id',$1,true),set_config('app.auth_version',$2,true),set_config('app.study_group_id',$3,true),set_config('app.research_project_id',$4,true)",
  u.accountId,String(u.authVersion),u.studyGroupId,project);
}
async function authorizedScopes(db,user,query,permissions){
 const {tenantId,accountId,authVersion}=user;
 await bind(db,user,user.researchProjectId);
 try{await assertHubAgent({db,tenantId,principal:user,hubKey:'lingshu-xinyu'});}
 catch(e){if(e.message==='HUB_SOURCE_SCOPE_REJECTED')denied();throw e;}
 const account=await db.account.findFirst({where:{id:accountId,tenantId,authVersion,status:'active',tenant:{status:'active'}},select:{role:true,isTenantAdmin:true}});
 if(!account||account.role!==user.role||account.role==='platform_admin')denied();
 const admin=account.role==='tenant_admin'&&account.isTenantAdmin===true;
 const groups=admin?(await db.studyGroup.findMany({where:{tenantId,status:'active'},select:{id:true}}))
  .map(g=>({studyGroupId:g.id,role:{key:'tenant_admin'}})):
  await db.studyGroupMembership.findMany({where:{tenantId,accountId,status:'active',studyGroup:{tenantId,status:'active'},role:{status:'active'}},
   select:{studyGroupId:true,role:{select:{key:true,menuPermissions:true,buttonPermissions:true}}}});
 const scopes=[];
 for(const {studyGroupId,role} of groups){
  if(!admin&&(!permissions(role.menuPermissions,['workbench'])||!permissions(role.buttonPermissions,['chat.use'])))continue;
  const scoped={...user,studyGroupId,studyGroupRoleKey:role.key};
  await bind(db,scoped);
  const member={tenantId,accountId,studyGroupId,status:'active'};
  const projects=await db.researchProject.findMany({
   where:{tenantId,studyGroupId,status:'active',...!admin&&{memberships:{some:member}}},
   select:{id:true,...!admin&&{memberships:{where:member,select:{roleKey:true},take:1}}},
  });
  for(const p of projects)if(admin||p.memberships?.length)scopes.push({...scoped,researchProjectId:p.id,researchProjectRoleKey:admin?'project_manager':p.memberships[0].roleKey});
 }
 const includes=target=>u=>u.studyGroupId===target.studyGroupId&&u.researchProjectId===target.researchProjectId;
 if(!scopes.some(includes(user)))denied();
 if(!query.researchProjectId)return scopes;
 const selected=scopes.filter(includes(query));if(!selected.length)denied();
 return selected;
}

const newest=(a,b)=>Number(b.pinned)-Number(a.pinned)||b.updatedAt-a.updatedAt||(a.id===b.id?0:a.id>b.id?-1:1);
const contentFilter=keyword=>({contains:keyword.replace(/[\\%_]/g,'\\$&'),mode:'insensitive'});
const matches=(text,keyword)=>typeof text==='string'&&text.toLowerCase().includes(keyword.toLowerCase());

async function candidates(db,scopes,agentId,{keyword,page,limit}){
 const entries=[];
 for(const scope of scopes){
  await bind(db,scope,scope.researchProjectId);
  const {where,orderBy}=hubHistoryQuery(scope,agentId);
  const select={id:true,pinned:true,updatedAt:true};
  if(keyword){
   // Shortlist matches only. Raw assistant text and metadata must never
   // determine inclusion until the normal answer projector has run.
   const filter=contentFilter(keyword);
   const question={tenantId:scope.tenantId,role:'user',content:filter};
   const original={tenantId:scope.tenantId,role:'user',meta:{path:['hubCommand','originalText'],string_contains:filter.contains,mode:'insensitive'}};
   where.AND=[{OR:[{title:filter},{messages:{some:question}},{messages:{some:original}},
    {messages:{some:{tenantId:scope.tenantId,role:'assistant',content:filter}}}]}];
   select.messages={where:question,select:{id:true},take:1};
  }
  const rows=await db.session.findMany({where,select,orderBy,...!keyword&&{take:page*limit+1}});
  for(const r of rows)entries.push({id:r.id,pinned:r.pinned,updatedAt:r.updatedAt,scope,asked:Boolean(r.messages?.length)});
 }
 return entries.sort(newest);
}

// Resolve only candidate rows from a bounded window. Audit names and
// article recovery keys must come from their original scope as well.
async function hydrate(db,entries,agentId,keyword){
 const byScope=new Map(),byId=new Map();
 for(const e of entries){
  if(!byScope.has(e.scope))byScope.set(e.scope,[]);
  byScope.get(e.scope).push(e);
 }
 for(const [scope,list] of byScope){
  await bind(db,scope,scope.researchProjectId);
  const {where,select}=hubHistoryQuery(scope,agentId);
  const rows=await db.session.findMany({where:{...where,id:{in:list.map(e=>e.id)}},select});
  const items=await projectHubHistoryPage(rows,scope,db,rows.length);
  const sessions=new Map(rows.map(row=>[row.id,row]));
  for(const item of items){
   const {studyGroupId,researchProjectId}=scope;
   const entry={item:{...item,studyGroupId,researchProjectId},session:sessions.get(item.id),scope};
   if(keyword&&!list.find(e=>e.id===item.id)?.asked&&!matches(item.title,keyword)){
    entry.answers=await db.message.findMany({where:{tenantId:scope.tenantId,sessionId:item.id,role:'assistant',content:contentFilter(keyword)},orderBy:[{createdAt:'desc'},{id:'desc'}]});
   }
   byId.set(item.id,entry);
  }
 }
 return entries.map(e=>byId.get(e.id)).filter(Boolean);
}

export async function searchHubHistory({user,agentId,input,read,permissions,projectAnswers}){
 const query=historySearchInput(input);
 if(!user||![user.tenantId,user.accountId,user.studyGroupId,user.researchProjectId].every(validId)||
    !Number.isSafeInteger(user.authVersion)||agentId!==user.tenantId+'-kb-research')denied();
 const {page,limit,keyword}=query,skip=(page-1)*limit;
 const result=await read(user,async db=>{
  const scopes=await authorizedScopes(db,user,query,permissions);
  const rows=await candidates(db,scopes,agentId,query);
  if(keyword)return rows;
  const selected=rows.slice(skip,skip+limit);
  const batch=await hydrate(db,selected,agentId);
  return{items:batch.map(e=>e.item),hasMore:rows.length>skip+limit,page,...(batch.length<selected.length?{unavailable:true}:{})};
 });
 if(!keyword)return result;
 const items=[];
 // Existing answer verification opens its own scoped transactions. Always
 // release the list transaction first, including on single-connection hosts.
 for(let i=0;i<result.length&&items.length<=skip+limit;i+=limit+1){
  const entries=await read(user,db=>hydrate(db,result.slice(i,i+limit+1),agentId,keyword));
  for(const {item,scope,session,answers} of entries){
   if(answers){
    let found=false;
    for(let j=0;j<answers.length&&!found;j+=4){
     const visible=await projectAnswers(scope,session,answers.slice(j,j+4));
     found=visible.some(m=>m.role==='assistant'&&['current','snapshot'].includes(m.meta?.sourceStatus)&&matches(m.content,keyword));
    }
    if(!found)continue;
   }
   items.push(item);if(items.length>skip+limit)break;
  }
 }
 // Permission and soft-delete can change during source checks. Fail closed
 // if a group or project disappeared; never use the old page as a fallback.
 const selected=items.slice(skip,skip+limit+1);
 return read(user,async db=>{
  const scopes=await authorizedScopes(db,user,query,permissions);
  const pageRows=selected.map(item=>{
   const scope=scopes.find(s=>s.studyGroupId===item.studyGroupId&&s.researchProjectId===item.researchProjectId);
   if(!scope)denied();return{id:item.id,scope};
  });
  const current=await hydrate(db,pageRows,agentId);
  if(current.length!==selected.length||current.some(({item},i)=>item.updatedAt.valueOf()!==selected[i].updatedAt.valueOf()))denied();
  return{items:current.slice(0,limit).map(e=>e.item),hasMore:current.length>limit,page};
 });
}
