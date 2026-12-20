// Same assignee-only preview as P01. The caller has checked workbench access
// and set the current study scope in this transaction.
export async function readMyStudyTasks(tx,scope,accountId){
 const rows=await tx.studyTask.findMany({
  where:{...scope,assigneeAccountId:accountId,acceptanceFixture:false,status:{in:['open','in_progress','blocked']}},
  select:{id:true,name:true,taskType:true,status:true,dueAt:true},
  orderBy:[{dueAt:'asc'},{createdAt:'desc'},{id:'desc'}],
  take:3
 });
 return rows.map(task=>({
  id:task.id,title:task.name||task.taskType,status:task.status,dueAt:task.dueAt?.toISOString()??null
 }));
}
