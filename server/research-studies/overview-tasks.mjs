import {taskTitle} from '../study-tasks/formal-task-links.mjs';
// Same assignee-only preview as P01. The caller has checked workbench access
// and set the current study scope in this transaction.
export async function readMyStudyTasks(tx,scope,accountId,{taskPreview,user,studyId}={}){
 const rows=await tx.studyTask.findMany({
  where:{...scope,assigneeAccountId:accountId,acceptanceFixture:false,status:{in:['open','in_progress','blocked']}},
  select:{id:true,name:true,taskType:true,status:true,dueAt:true},
  orderBy:[{dueAt:'asc'},{createdAt:'desc'},{id:'desc'}],
  take:3
 });
 const items=taskPreview?await taskPreview(tx,user,scope,studyId,rows):rows;
 return items?.map(task=>({
  id:task.id,title:taskTitle(task),...(task.context?{context:task.context}:{}),status:task.status,dueAt:task.dueAt?.toISOString()??null
 }));
}
