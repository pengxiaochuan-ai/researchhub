const names={
 enrollment_check:'入组核对',scale_entry:'量表录入',data_capture:'访视数据采集',file_upload:'文件上传',
 quality_review:'质量审阅',data_query:'数据质疑',deviation_handling:'偏离处理',custom:'研究任务'
};
export function taskSearchFilter(text,projects){
 if(!text)return {};
 const literal=text.replace(/[\\%_]/g,'\\$&');
 const types=Object.keys(names).filter(key=>names[key].includes(text));
 const ids=projects.filter(p=>p.name?.toLowerCase().includes(text.toLowerCase())).map(p=>p.id);
 return {AND:[{OR:[{name:{contains:literal,mode:'insensitive'}},{id:text},
  ...(types.length?[{taskType:{in:types}}]:[]),...(ids.length?[{researchProjectId:{in:ids}}]:[])]}]};
}
export function taskTitle({name,taskType}){
 if(name&&name!==taskType)return name;
 if(Object.hasOwn(names,taskType))return names[taskType];
 return /\p{Script=Han}/u.test(taskType)?taskType:'研究任务';
}

const restricted=kind=>({kind,status:'restricted'});
export async function safeTaskSource(resolve,input,task){
 try{
  const value=await resolve(input);
  if(task?.subjectId&&value.subjectId!==task.subjectId)return restricted(input.kind);
  return {kind:input.kind,status:value.current===false?'changed':'current',label:value.label,
   navigation:value.navigation,subjectCode:value.subjectCode,visitName:value.visitName,visitStatus:value.visitStatus,
   canCapture:value.current!==false&&value.canCapture===true,
   ...(value.formTitle!==undefined?{formTitle:value.formTitle,revisionNo:value.revisionNo}:{}),
   ...(value.context?{context:value.context}:{})};
 }catch(error){
  const code=error.code??error.getResponse?.()?.code;
  if([403,404,409,422].includes(error.status??error.getStatus?.())||
   ['RESEARCH_FORBIDDEN','PARTICIPATION_CAPTURE_BLOCKED','FORM_REVISION_NOT_FOUND','FORM_REVISION_INTEGRITY_INVALID','PROTOCOL_BINDING_CHANGED'].includes(code))return restricted(input.kind);
  throw error;
 }
}

// Only accept rows already projected by the assignee preview or the task visibility query.
// The context table also stores explicit unlink decisions. Never infer a replacement for one.
export async function attachTaskLinks(db,s,items,resolve,assigneeId=null){
 if(!items.length)return [];
 const ids=items.map(item=>item.id);
 const records=await db.$queryRaw`SELECT t.id,t."taskType",t."subjectId",t."enrollmentId",t."subjectVisitId",
    c.kind,c.source_id,c.parent_id,c.root_id,c.source_version,c.source_hash
   FROM public.study_task t LEFT JOIN rh_study_tasks.context c
    ON c.task_id=t.id AND c.tenant_id=t."tenantId" AND c.study_group_id=t."studyGroupId" AND c.research_project_id=t."researchProjectId"
   WHERE t."tenantId"=${s.tenantId} AND t."studyGroupId"=${s.studyGroupId} AND t."researchProjectId"=${s.researchProjectId}
    AND t.id=ANY(${ids}::text[]) AND NOT t."acceptanceFixture"
    AND (${assigneeId}::text IS NULL OR t."assigneeAccountId"=${assigneeId})
   ORDER BY t."subjectVisitId",t.id`;
 const visible=new Set(records.map(row=>row.id));
 const contexts=new Map(),cache=new Map();
 // Reuse only this transaction's validated source and keep each task's binding check separate.
 const once=input=>{
  const key=JSON.stringify(input);
  if(!cache.has(key))cache.set(key,resolve(input));
  return cache.get(key);
 };
 for(const row of records){
  if(row.kind!==null){
   if(['formal_visit','formal_response_ref'].includes(row.kind)){
    contexts.set(row.id,await safeTaskSource(once,{kind:row.kind,sourceId:row.source_id,parentId:row.parent_id,
     rootId:row.root_id,sourceVersion:row.source_version,sourceHash:row.source_hash},row));
   }
   continue;
  }
  if(row.taskType!=='data_capture'||!row.subjectVisitId)continue;
  const kind='formal_visit';
  const result=row.subjectId&&row.enrollmentId?await safeTaskSource(once,{kind,sourceId:row.subjectVisitId},row):null;
  const ref=result?.context;
  contexts.set(row.id,ref&&ref.sourceId===row.subjectVisitId&&ref.parentId===row.enrollmentId&&ref.rootId===row.subjectId?
   {...result,origin:'enrollment'}:restricted(kind));
 }
 return items.filter(item=>visible.has(item.id)).map(item=>({...item,name:taskTitle(item),
  ...(contexts.has(item.id)?{context:contexts.get(item.id)}:{})}));
}
