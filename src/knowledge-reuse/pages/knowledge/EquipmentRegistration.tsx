import {useState} from 'react';
import {api,ApiError} from '../../api/client';

export type Equipment={device:string,model:string,capture:string,mode:string,validUntil:string,simulation:boolean,state:'pending'|'verified'|'expired'|'withdrawn'};
export const equipmentState={pending:'待独立审核',verified:'已核实',expired:'已过期',withdrawn:'已撤销'};

export function EquipmentRegistration({kbId,onSaved}:{kbId:string,onSaved:(id:string)=>Promise<void>}){
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [done,setDone]=useState(false);
 return <details className="shrink-0 overflow-y-auto border-b border-ink-100 px-3 py-2 text-sm" style={{maxHeight:'55%'}}>
  <summary className="cursor-pointer text-brand-700">登记脑电设备</summary>
  <form className="mt-2 grid gap-2" onSubmit={async event=>{
   event.preventDefault();
   if(busy||done)return;
   const form=new FormData(event.currentTarget);
   setBusy(true);setMessage('');
   try{
    const result=await api.post<{state:string,docId:string}>('/research-plan-drafts/agent-equipment',{
     kbId,model:String(form.get('model')).trim(),capture:form.get('capture'),mode:form.get('mode'),
     simulation:form.get('purpose')==='simulation',validUntil:form.get('validUntil')
    });
    setDone(true);
    setMessage(result.state==='verified'?'已核实。':'登记已提交，请由另一位管理员在共享库审核。');
    try{await onSaved(result.docId);}catch{setMessage('登记已保存，刷新共享库即可核对。');}
   }catch(e){setMessage(e instanceof ApiError?e.message:'暂时无法核对提交结果，请在共享库核对登记后重试。');}
   finally{setBusy(false);}
  }}>
   <fieldset disabled={busy||done} className="grid min-w-0 gap-2">
    <label>用途<select className="input w-full" name="purpose" required defaultValue=""><option value="" disabled>请选择</option><option value="simulation">合成演练</option><option value="actual">实际研究</option></select></label>
    <label>设备型号<input className="input w-full" name="model" required maxLength={48} autoComplete="off" placeholder="只填型号，不填序列号或姓名"/></label>
    <label>可采集内容<select className="input w-full" name="capture" required defaultValue=""><option value="" disabled>请选择</option><option>静息态脑电</option><option>事件相关电位</option><option>静息态脑电和事件相关电位</option></select></label>
    <label>采集方式<select className="input w-full" name="mode" required defaultValue=""><option value="" disabled>请选择</option><option>现场</option><option>远程</option><option>现场和远程</option></select></label>
    <label>有效至<input className="input w-full" required name="validUntil" type="date"/></label>
    <button className="btn-primary" type="submit">{done?'已提交':busy?'提交中…':'提交设备登记'}</button>
   </fieldset>
   {message&&<p role="status">{message}</p>}
  </form>
 </details>;
}

export function EquipmentReadback({value}:{value?:Equipment|null}){
 if(!value)return <p role="alert" className="p-4">当前登记无法核实，请重新登记。</p>;
 return <section className="overflow-y-auto p-5" aria-label="设备登记详情">
  <h3 className="mb-3 font-semibold">{value.simulation?'合成演练 · 仅供模拟':'实际研究'} · {value.device}</h3>
  <p>设备型号　{value.model}</p>
  <p>采集内容　{value.capture}</p>
  <p>采集方式　{value.mode}</p>
  <p>有效至　{value.validUntil}</p>
  <p className="mt-3">{value.state==='withdrawn'||value.state==='expired'?'如需更新，请先将失效登记移入回收站再重新登记。':'本登记仅用于核对研究条件。采集仍须按批准方案执行。'}</p>
 </section>;
}
