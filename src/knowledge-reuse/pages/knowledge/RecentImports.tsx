import {useState} from 'react';
import {api} from '../../api/client';
import {rejectionReasons,type RecentBatch} from './knowledge-import-batch';
import {DIRECT_IDENTIFIER_DISCARDED} from './knowledge-import-decision';

type Task = {id:string;status:string;docId?:string|null;errorCode?:string;errorMessage?:string};

export default function RecentImports({batch,onOpen}:{batch:RecentBatch;onOpen:(id:string)=>void}){
  const [open,setOpen]=useState(false), [loading,setLoading]=useState(false);
  const [tasks,setTasks]=useState<Map<string,Task>|null>(null);
  async function toggle(){
    if(open){setOpen(false);return;}
    setOpen(true);
    if(!batch.taskIds.length)return;
    setLoading(true);setTasks(null);
    try {
      const rows=await api.post<Task[]>('/knowledge/docs/import/status',{taskIds:batch.taskIds});
      setTasks(new Map(rows.map(row=>[row.id,row])));
    }catch{setTasks(null);}
    finally{setLoading(false);}
  }
  return <div className="shrink-0 border-b border-ink-100 px-3 py-2 text-sm">
    <button type="button" aria-expanded={open} disabled={loading} className="text-brand-700 underline" onClick={toggle}>
      {open?'收起最近导入':'查看最近导入任务'}（{batch.taskIds.length+(batch.rejected?.length??0)}）
    </button>
    {open&&<div className="max-h-48 overflow-y-auto break-words">
      <p>仅显示本标签页最近一批，文件名来自本次选择。</p>
      {batch.rejected?.map((item,i)=><details className="py-1" key={i}>
        <summary className="cursor-pointer text-red-700">{item.filename} · 导入失败（未入队）</summary>
        <p>{rejectionReasons[item.reason]}</p>
      </details>)}
      {!batch.taskIds.length?null:loading?<p role="status">正在核对导入结果…</p>:!tasks?<p role="alert">暂时无法读取，请稍后再查看，无需重新上传。</p>:
        <ul>{batch.taskIds.map(id=>{
          const task=tasks.get(id),name=batch.filenames[id];
          const label=task?.errorCode===DIRECT_IDENTIFIER_DISCARDED?'未保存':task?.errorMessage||(!task?'无访问权限或任务已失效':task.status==='failed'?'导入失败':task.status==='blocked'?'需要核对':'仍在处理');
          return <li key={id} className="py-1">{task?.status==='complete'&&task.docId?
            <button type="button" className="text-left text-brand-700 underline" onClick={()=>onOpen(task.docId!)}>{name} · 查看文档</button>
           :task?.status==='failed'&&task.errorCode!==DIRECT_IDENTIFIER_DISCARDED?<details>
             <summary className="cursor-pointer text-red-700">{name} · 导入失败</summary>
             <p>{label}</p>
           </details>:<span>{name} · {label}</span>}</li>;
        })}</ul>}
      {batch.skipped.map((notice,i)=><p key={i}>{notice}</p>)}
    </div>}
  </div>;
}
