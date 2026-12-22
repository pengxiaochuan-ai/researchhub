// Keep one active A02 panel read per report. Rechecking current authorization
// goes ahead of secondary panels that have not started. Never cache a grant,
// interrupt a live transaction, or queue a user write behind background reads.
const reportStatus=/^\/research-assets\/[A-Za-z0-9_-]{1,160}\/versions\/[1-9][0-9]*\/report-qa$/;
export function createReportReads(){
 const checks=[],panels=[];
 let busy=false;
 async function next(){
  const item=checks.shift()??panels.shift();
  if(!item){busy=false;return;}
  try{
   if(item.canProceed&&!item.canProceed())throw new Error('当前报告权限需要重新核对。');
   item.resolve(await item.read());
  }catch(error){item.reject(error);}
  finally{queueMicrotask(next);}
 }
 return (client,canProceed)=>({
  ...client,
  get(path,...args){
   if(!path.startsWith('/research-assets/'))return client.get(path,...args);
   return new Promise((resolve,reject)=>{
    const queue=reportStatus.test(path)?checks:panels;
    queue.push({canProceed,resolve,reject,read:()=>client.get(path,...args)});
    if(!busy){busy=true;queueMicrotask(next);}
   });
  }
 });
}
